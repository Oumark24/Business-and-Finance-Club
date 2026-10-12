-- Run as a trusted database owner against a disposable/local Supabase database:
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/database/core_wallet.sql
-- Every synthetic auth/member/account/ledger row is rolled back at the end.
-- This file is also run as one explicit transaction against the empty project
-- during validation; it must never be run without its final ROLLBACK.

BEGIN;

-- A pre-existing project event-trigger helper must not be directly callable
-- through app roles, while its automatic RLS behavior remains intact.
DO $event_trigger_test$
DECLARE
  v_function oid := to_regprocedure('public.rls_auto_enable()')::oid;
  v_rls_enabled boolean;
BEGIN
  IF v_function IS NOT NULL THEN
    IF has_function_privilege('anon', v_function, 'EXECUTE')
        OR has_function_privilege('authenticated', v_function, 'EXECUTE')
        OR has_function_privilege('service_role', v_function, 'EXECUTE') THEN
      RAISE EXCEPTION 'assertion_failed: app role can directly execute rls_auto_enable';
    END IF;

    EXECUTE 'CREATE TABLE public.rls_auto_enable_security_test (id integer PRIMARY KEY)';
    SELECT c.relrowsecurity INTO v_rls_enabled
    FROM pg_catalog.pg_class AS c
    JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'rls_auto_enable_security_test'
    LIMIT 1;
    IF NOT COALESCE(v_rls_enabled, false) THEN
      RAISE EXCEPTION 'assertion_failed: RLS event trigger stopped enabling RLS';
    END IF;
    EXECUTE 'DROP TABLE public.rls_auto_enable_security_test';
  END IF;
END;
$event_trigger_test$;

INSERT INTO auth.users (id, aud, role, email, email_confirmed_at, created_at, updated_at)
VALUES
  ('10000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'wallet-sender-test@example.invalid', now(), now(), now()),
  ('10000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'wallet-recipient-test@example.invalid', now(), now(), now()),
  ('10000000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'wallet-outsider-test@example.invalid', now(), now(), now());

INSERT INTO public.clubs (id, name)
VALUES
  ('20000000-0000-4000-8000-000000000001', 'Rollback-only wallet test club'),
  ('20000000-0000-4000-8000-000000000002', 'Rollback-only other club');

INSERT INTO public.members (id, club_id, display_name, role)
VALUES
  ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'Test Sender', 'member'),
  ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001', 'Test Recipient', 'member'),
  ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000002', 'Test Outsider', 'member');

INSERT INTO public.accounts (id, club_id, member_id, kind, system_code)
VALUES
  ('30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'wallet', NULL),
  ('30000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'savings', NULL),
  ('30000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002', 'wallet', NULL),
  ('30000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000003', 'wallet', NULL),
  ('30000000-0000-4000-8000-000000000005', '20000000-0000-4000-8000-000000000001', NULL, 'system', 'treasury'),
  ('30000000-0000-4000-8000-000000000006', '20000000-0000-4000-8000-000000000002', NULL, 'system', 'treasury');

-- Test-only initial funding; treasury is a counter-account and may be negative.
INSERT INTO public.ledger_entries (id, club_id, kind, memo, created_by)
VALUES ('40000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'transfer', 'Rollback-only test funding', '10000000-0000-4000-8000-000000000001');

INSERT INTO public.ledger_legs (entry_id, club_id, account_id, delta_cents)
VALUES
  ('40000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000005', -2500),
  ('40000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001', 2000),
  ('40000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000002', 300),
  ('40000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000003', 200);

SET CONSTRAINTS ALL IMMEDIATE;
SET CONSTRAINTS ALL DEFERRED;

DO $test$
DECLARE
  v_entry_id uuid;
  v_sender_balance bigint;
  v_wallet_balance bigint;
  v_savings_balance bigint;
  v_trade_order_id uuid;
  v_trade_entry_id uuid;
  v_trade_shares bigint;
  v_trade_count bigint;
  v_proposal_id uuid;
  v_other_proposal_id uuid;
  v_proposal_status text;
  v_submitted_at timestamptz;
  v_proposal_count bigint;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);

  SELECT result.proposal_id, result.proposal_status, result.submitted_at
    INTO v_proposal_id, v_proposal_status, v_submitted_at
  FROM public.rpc_submit_business_proposal(
    'Student Supply Studio', 'product',
    'Students need an easier way to find reusable school supplies.',
    'A student-run service would organize and share reusable supplies.',
    'Start by asking classmates what supplies they reuse and need.'
  ) AS result
  LIMIT 1;
  IF v_proposal_id IS NULL OR v_proposal_status <> 'submitted' OR v_submitted_at IS NULL THEN
    RAISE EXCEPTION 'assertion_failed: proposal submission did not start in submitted status';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
  SELECT result.proposal_id INTO v_other_proposal_id
  FROM public.rpc_submit_business_proposal(
    'Campus Repair Desk', 'service',
    'Students need help with simple school-item repairs.',
    'A peer service would share repair guidance for common items.',
    'First, list safe repairs students can explain to one another.'
  ) AS result
  LIMIT 1;
  IF v_other_proposal_id IS NULL OR v_other_proposal_id = v_proposal_id THEN
    RAISE EXCEPTION 'assertion_failed: second member proposal was not distinct';
  END IF;
  PERFORM set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);

  BEGIN
    PERFORM public.rpc_submit_business_proposal(
      'Invalid Proposal', 'finance',
      'Students need a better way to organize shared school supplies.',
      'A simple student-created organizer for reusable supplies.',
      'Ask classmates what they need and sketch a first version.'
    );
    RAISE EXCEPTION 'assertion_failed: invalid proposal category accepted';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'invalid_proposal_category' THEN RAISE; END IF;
  END;

  SELECT count(*) INTO v_proposal_count FROM public.business_proposals
  WHERE member_id = '10000000-0000-4000-8000-000000000001' LIMIT 1;
  IF v_proposal_count <> 1 THEN RAISE EXCEPTION 'assertion_failed: proposal rows are not scoped by member'; END IF;

  SELECT result.entry_id, result.sender_balance_cents
    INTO v_entry_id, v_sender_balance
  FROM public.rpc_transfer(
    '10000000-0000-4000-8000-000000000002', 150, 'Test transfer',
    '50000000-0000-4000-8000-000000000001'
  ) AS result
  LIMIT 1;
  IF v_sender_balance <> 1850 THEN RAISE EXCEPTION 'assertion_failed: transfer balance'; END IF;
  SET CONSTRAINTS ALL IMMEDIATE;
  SET CONSTRAINTS ALL DEFERRED;

  BEGIN
    PERFORM public.rpc_transfer(
      '10000000-0000-4000-8000-000000000002', 150, 'replay',
      '50000000-0000-4000-8000-000000000001'
    );
    RAISE EXCEPTION 'assertion_failed: duplicate request accepted';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'duplicate_request' THEN RAISE; END IF;
  END;

  BEGIN
    PERFORM public.rpc_transfer(
      '10000000-0000-4000-8000-000000000002', 999999, 'overdraft',
      '50000000-0000-4000-8000-000000000002'
    );
    RAISE EXCEPTION 'assertion_failed: transfer overdraft accepted';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'insufficient_funds' THEN RAISE; END IF;
  END;

  BEGIN
    PERFORM public.rpc_transfer(
      '10000000-0000-4000-8000-000000000001', 1, 'self',
      '50000000-0000-4000-8000-000000000003'
    );
    RAISE EXCEPTION 'assertion_failed: self transfer accepted';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'self_transfer' THEN RAISE; END IF;
  END;

  BEGIN
    PERFORM public.rpc_transfer(
      '10000000-0000-4000-8000-000000000003', 1, 'cross-club',
      '50000000-0000-4000-8000-000000000004'
    );
    RAISE EXCEPTION 'assertion_failed: cross-club transfer accepted';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'recipient_not_in_club' THEN RAISE; END IF;
  END;

  SELECT result.wallet_balance_cents, result.savings_balance_cents
    INTO v_wallet_balance, v_savings_balance
  FROM public.rpc_move(
    'wallet_to_savings', 500, '50000000-0000-4000-8000-000000000005'
  ) AS result
  LIMIT 1;
  IF v_wallet_balance <> 1350 OR v_savings_balance <> 800 THEN
    RAISE EXCEPTION 'assertion_failed: wallet_to_savings balances';
  END IF;
  SET CONSTRAINTS ALL IMMEDIATE;
  SET CONSTRAINTS ALL DEFERRED;

  SELECT result.wallet_balance_cents, result.savings_balance_cents
    INTO v_wallet_balance, v_savings_balance
  FROM public.rpc_move(
    'savings_to_wallet', 100, '50000000-0000-4000-8000-000000000006'
  ) AS result
  LIMIT 1;
  IF v_wallet_balance <> 1450 OR v_savings_balance <> 700 THEN
    RAISE EXCEPTION 'assertion_failed: savings_to_wallet balances';
  END IF;
  SET CONSTRAINTS ALL IMMEDIATE;
  SET CONSTRAINTS ALL DEFERRED;

  IF (SELECT count(*) FROM public.v_balances WHERE account_id IN (
    '30000000-0000-4000-8000-000000000001',
    '30000000-0000-4000-8000-000000000002'
  ) LIMIT 1) <> 2 THEN RAISE EXCEPTION 'assertion_failed: derived balances missing'; END IF;
  IF (SELECT sum(balance_cents) FROM public.v_balances WHERE account_id IN (
    '30000000-0000-4000-8000-000000000001',
    '30000000-0000-4000-8000-000000000002'
  ) LIMIT 1) <> 2150 THEN RAISE EXCEPTION 'assertion_failed: wallet/savings move was not neutral'; END IF;

  -- Buy and sell use the database fixture (ORBT = 1000 cents) and the club's
  -- default 50 bp fee: 5 cents on each one-share trade.
  SELECT result.trade_order_id, result.entry_id, result.wallet_balance_cents, result.shares_held
    INTO v_trade_order_id, v_trade_entry_id, v_wallet_balance, v_trade_shares
  FROM public.rpc_trade('ORBT', 'buy', 1, '50000000-0000-4000-8000-000000000008') AS result
  LIMIT 1;
  IF v_wallet_balance <> 445 OR v_trade_shares <> 1 THEN
    RAISE EXCEPTION 'assertion_failed: simulated buy balance or position';
  END IF;
  SET CONSTRAINTS ALL IMMEDIATE;
  SET CONSTRAINTS ALL DEFERRED;

  BEGIN
    PERFORM public.rpc_trade('ORBT', 'buy', 1, '50000000-0000-4000-8000-000000000008');
    RAISE EXCEPTION 'assertion_failed: duplicate trade request accepted';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'duplicate_request' THEN RAISE; END IF;
  END;
  SELECT count(*) INTO v_trade_count FROM public.simulated_trade_orders
  WHERE member_id = '10000000-0000-4000-8000-000000000001' LIMIT 1;
  IF v_trade_count <> 1 THEN RAISE EXCEPTION 'assertion_failed: duplicate trade created another order'; END IF;

  SELECT result.wallet_balance_cents, result.shares_held
    INTO v_wallet_balance, v_trade_shares
  FROM public.rpc_trade('ORBT', 'sell', 1, '50000000-0000-4000-8000-000000000009') AS result
  LIMIT 1;
  IF v_wallet_balance <> 1440 OR v_trade_shares <> 0 THEN
    RAISE EXCEPTION 'assertion_failed: simulated sell balance or position';
  END IF;
  SET CONSTRAINTS ALL IMMEDIATE;
  SET CONSTRAINTS ALL DEFERRED;

  BEGIN
    PERFORM public.rpc_trade('ORBT', 'buy', 2, '50000000-0000-4000-8000-000000000010');
    RAISE EXCEPTION 'assertion_failed: underfunded simulated buy accepted';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'insufficient_funds' THEN RAISE; END IF;
  END;

  BEGIN
    PERFORM public.rpc_trade('ORBT', 'sell', 1, '50000000-0000-4000-8000-000000000011');
    RAISE EXCEPTION 'assertion_failed: sale of unowned shares accepted';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'insufficient_shares' THEN RAISE; END IF;
  END;

  BEGIN
    PERFORM public.rpc_trade('ORBT', 'buy', 0, '50000000-0000-4000-8000-000000000012');
    RAISE EXCEPTION 'assertion_failed: zero-share trade accepted';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'invalid_quantity' THEN RAISE; END IF;
  END;

  BEGIN
    PERFORM public.rpc_trade('ORBT', 'buy', 1.5, '50000000-0000-4000-8000-000000000013');
    RAISE EXCEPTION 'assertion_failed: fractional-share trade accepted';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'invalid_quantity' THEN RAISE; END IF;
  END;

  SELECT count(*) INTO v_trade_count FROM public.simulated_trade_orders
  WHERE member_id = '10000000-0000-4000-8000-000000000001' LIMIT 1;
  IF v_trade_count <> 2 THEN RAISE EXCEPTION 'assertion_failed: expected one buy and one sell order'; END IF;
  IF (SELECT COALESCE(sum(leg.delta_cents), 0)
      FROM public.ledger_legs AS leg
      JOIN public.ledger_entries AS entry ON entry.id = leg.entry_id
      WHERE entry.kind = 'trade' LIMIT 1) <> 0 THEN
    RAISE EXCEPTION 'assertion_failed: trade ledger entries do not balance';
  END IF;

  IF has_table_privilege('authenticated', 'public.ledger_entries', 'INSERT') THEN
    RAISE EXCEPTION 'assertion_failed: authenticated can directly insert ledger entries';
  END IF;
  IF has_table_privilege('authenticated', 'public.ledger_legs', 'INSERT') THEN
    RAISE EXCEPTION 'assertion_failed: authenticated can directly insert ledger legs';
  END IF;
  IF has_table_privilege('authenticated', 'public.accounts', 'UPDATE') THEN
    RAISE EXCEPTION 'assertion_failed: authenticated can directly update accounts';
  END IF;
  IF has_table_privilege('authenticated', 'public.processed_requests', 'SELECT') THEN
    RAISE EXCEPTION 'assertion_failed: authenticated can directly read request markers';
  END IF;
  IF has_table_privilege('authenticated', 'public.member_positions', 'INSERT')
      OR has_table_privilege('authenticated', 'public.member_positions', 'UPDATE')
      OR has_table_privilege('authenticated', 'public.member_positions', 'DELETE') THEN
    RAISE EXCEPTION 'assertion_failed: authenticated can directly write positions';
  END IF;
  IF has_table_privilege('authenticated', 'public.simulated_trade_orders', 'INSERT')
      OR has_table_privilege('authenticated', 'public.simulated_market_quotes', 'UPDATE') THEN
    RAISE EXCEPTION 'assertion_failed: authenticated can directly write trade or quote data';
  END IF;
  IF has_table_privilege('authenticated', 'public.business_proposals', 'INSERT')
      OR has_table_privilege('authenticated', 'public.business_proposals', 'UPDATE')
      OR has_table_privilege('authenticated', 'public.business_proposals', 'DELETE') THEN
    RAISE EXCEPTION 'assertion_failed: authenticated can directly change business proposals';
  END IF;
  IF NOT has_table_privilege('authenticated', 'public.savings_goals', 'SELECT')
      OR NOT has_table_privilege('authenticated', 'public.savings_goals', 'DELETE')
      OR has_table_privilege('authenticated', 'public.savings_goals', 'INSERT')
      OR has_table_privilege('authenticated', 'public.savings_goals', 'UPDATE') THEN
    RAISE EXCEPTION 'assertion_failed: savings-goal table-level grants are too broad or incomplete';
  END IF;
  IF NOT has_column_privilege('authenticated', 'public.savings_goals', 'goal_name', 'INSERT')
      OR NOT has_column_privilege('authenticated', 'public.savings_goals', 'target_cents', 'INSERT')
      OR has_column_privilege('authenticated', 'public.savings_goals', 'member_id', 'INSERT')
      OR NOT has_column_privilege('authenticated', 'public.savings_goals', 'goal_name', 'UPDATE')
      OR NOT has_column_privilege('authenticated', 'public.savings_goals', 'target_cents', 'UPDATE')
      OR has_column_privilege('authenticated', 'public.savings_goals', 'member_id', 'UPDATE')
      OR has_column_privilege('authenticated', 'public.savings_goals', 'updated_at', 'UPDATE') THEN
    RAISE EXCEPTION 'assertion_failed: savings-goal column grants allow owner or timestamp tampering';
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'savings_goals'
      AND column_name = 'saved_cents'
    LIMIT 1
  ) THEN RAISE EXCEPTION 'assertion_failed: savings goals contain a client-editable saved balance'; END IF;
  IF has_function_privilege('anon', 'public.rpc_submit_business_proposal(text,text,text,text,text)', 'EXECUTE')
      OR NOT has_function_privilege('authenticated', 'public.rpc_submit_business_proposal(text,text,text,text,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'assertion_failed: proposal submission RPC grants are incorrect';
  END IF;
  IF NOT (
    SELECT c.relrowsecurity
    FROM pg_catalog.pg_class AS c
    JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'ledger_legs'
    LIMIT 1
  ) THEN RAISE EXCEPTION 'assertion_failed: ledger RLS is not enabled'; END IF;

  BEGIN
    UPDATE public.ledger_legs SET delta_cents = delta_cents
    WHERE entry_id = '40000000-0000-4000-8000-000000000001'
      AND account_id = '30000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'assertion_failed: ledger update accepted';
  EXCEPTION WHEN SQLSTATE '55000' THEN
    IF SQLERRM <> 'append_only_record' THEN RAISE; END IF;
  END;

  -- The deferred database constraint independently rejects an unbalanced post.
  BEGIN
    INSERT INTO public.ledger_entries (club_id, kind, memo, created_by)
    VALUES ('20000000-0000-4000-8000-000000000001', 'transfer', 'Invalid test post', '10000000-0000-4000-8000-000000000001')
    RETURNING id INTO v_entry_id;
    INSERT INTO public.ledger_legs (entry_id, club_id, account_id, delta_cents)
    VALUES (v_entry_id, '20000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001', -1);
    SET CONSTRAINTS ALL IMMEDIATE;
    RAISE EXCEPTION 'assertion_failed: unbalanced post accepted';
  EXCEPTION WHEN SQLSTATE '23514' THEN
    IF SQLERRM NOT IN ('ledger_entry_needs_two_legs', 'ledger_entry_unbalanced') THEN RAISE; END IF;
  END;
  SET CONSTRAINTS ALL DEFERRED;
END;
$test$;

-- Exercise authenticated-user RLS after fixture creation and RPC tests.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true) LIMIT 1;
DO $rls_test$
DECLARE
  v_goal_id uuid;
  v_other_goal_id uuid;
  v_goal_owner uuid;
  v_target_cents bigint;
  v_count bigint;
  v_rows bigint;
  v_balance_before bigint;
  v_balance_after bigint;
  v_entries_before bigint;
  v_entries_after bigint;
  v_legs_before bigint;
  v_legs_after bigint;
BEGIN
  IF (SELECT count(*) FROM public.members LIMIT 1) <> 1 THEN
    RAISE EXCEPTION 'assertion_failed: member RLS exposed another profile or hid the caller';
  END IF;
  IF (SELECT count(*) FROM public.accounts LIMIT 1) <> 2 THEN
    RAISE EXCEPTION 'assertion_failed: account RLS did not restrict to the caller';
  END IF;
  IF (SELECT count(*) FROM public.v_balances LIMIT 1) <> 2 THEN
    RAISE EXCEPTION 'assertion_failed: balance view did not honor caller RLS';
  END IF;
  IF (SELECT count(*) FROM public.simulated_market_assets LIMIT 1) <> 5 THEN
    RAISE EXCEPTION 'assertion_failed: authenticated market catalog unavailable';
  END IF;
  IF (SELECT count(*) FROM public.member_positions LIMIT 1) <> 0 THEN
    RAISE EXCEPTION 'assertion_failed: closed position remains visible';
  END IF;
  IF (SELECT count(*) FROM public.simulated_trade_orders LIMIT 1) <> 2 THEN
    RAISE EXCEPTION 'assertion_failed: caller cannot read own trade history';
  END IF;
  IF (SELECT count(*) FROM public.business_proposals LIMIT 1) <> 1 THEN
    RAISE EXCEPTION 'assertion_failed: proposal RLS exposed another member or hid the caller';
  END IF;
  IF (SELECT count(*) FROM public.ledger_legs LIMIT 1) <> 7 THEN
    RAISE EXCEPTION 'assertion_failed: ledger leg RLS did not restrict rows to the caller';
  END IF;
  IF has_table_privilege(current_user, 'public.ledger_entries', 'INSERT') THEN
    RAISE EXCEPTION 'assertion_failed: authenticated SQL can directly write ledger entries';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.rpc_move(
      'wallet_to_savings', 50, '50000000-0000-4000-8000-000000000007'
    ) LIMIT 1
  ) THEN RAISE EXCEPTION 'assertion_failed: authenticated RPC invocation failed'; END IF;
  PERFORM set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
  IF (SELECT count(*) FROM public.business_proposals LIMIT 1) <> 1 THEN
    RAISE EXCEPTION 'assertion_failed: second member cannot read their own proposal';
  END IF;
  PERFORM set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);
  IF (SELECT count(*) FROM public.business_proposals LIMIT 1) <> 0 THEN
    RAISE EXCEPTION 'assertion_failed: outsider can read another member proposal';
  END IF;
  PERFORM set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);

  -- Save financial state after all intentional transfer/move/trade RPC checks.
  SELECT COALESCE(sum(balance_cents), 0)::bigint INTO v_balance_before
  FROM public.v_balances
  WHERE account_id IN ('30000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000002')
  LIMIT 1;
  SELECT count(*) INTO v_entries_before FROM public.ledger_entries LIMIT 1;
  SELECT count(*) INTO v_legs_before FROM public.ledger_legs LIMIT 1;

  INSERT INTO public.savings_goals (goal_name, target_cents)
  VALUES ('Emergency fund', 5000)
  RETURNING id INTO v_goal_id;
  SELECT member_id INTO v_goal_owner FROM public.savings_goals WHERE id = v_goal_id LIMIT 1;
  IF v_goal_owner <> '10000000-0000-4000-8000-000000000001' THEN
    RAISE EXCEPTION 'assertion_failed: savings-goal ownership was not derived from auth.uid()';
  END IF;

  UPDATE public.savings_goals
  SET goal_name = 'Emergency fund target', target_cents = 9000
  WHERE id = v_goal_id
  RETURNING target_cents INTO v_target_cents;
  IF v_target_cents <> 9000 THEN RAISE EXCEPTION 'assertion_failed: owner could not edit their goal'; END IF;

  BEGIN
    INSERT INTO public.savings_goals (member_id, goal_name, target_cents)
    VALUES ('10000000-0000-4000-8000-000000000002', 'Spoofed owner', 1000);
    RAISE EXCEPTION 'assertion_failed: client supplied another owner on goal insert';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    UPDATE public.savings_goals SET member_id = '10000000-0000-4000-8000-000000000002'
    WHERE id = v_goal_id;
    RAISE EXCEPTION 'assertion_failed: client reassigned goal ownership';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    INSERT INTO public.savings_goals (goal_name, target_cents) VALUES ('Zero target', 0);
    RAISE EXCEPTION 'assertion_failed: zero savings-goal target accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO public.savings_goals (goal_name, target_cents)
    VALUES ('Target beyond safe integer', 9007199254740992);
    RAISE EXCEPTION 'assertion_failed: out-of-range savings-goal target accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    UPDATE public.savings_goals SET target_cents = 0 WHERE id = v_goal_id;
    RAISE EXCEPTION 'assertion_failed: invalid savings-goal edit accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO public.savings_goals (goal_name, target_cents) VALUES ('   ', 1000);
    RAISE EXCEPTION 'assertion_failed: blank savings-goal name accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  -- A malicious authenticated client still cannot directly mutate the ledger.
  BEGIN
    INSERT INTO public.ledger_entries (club_id, kind, memo, created_by)
    VALUES ('20000000-0000-4000-8000-000000000001', 'transfer', 'Forged entry', '10000000-0000-4000-8000-000000000001');
    RAISE EXCEPTION 'assertion_failed: authenticated client inserted a ledger entry';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    UPDATE public.ledger_legs SET delta_cents = delta_cents + 1
    WHERE entry_id = '40000000-0000-4000-8000-000000000001'
      AND account_id = '30000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'assertion_failed: authenticated client altered a ledger leg';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  -- A second member can create their own goal but cannot see or change the first.
  PERFORM set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
  INSERT INTO public.savings_goals (goal_name, target_cents)
  VALUES ('Class trip', 12000)
  RETURNING id INTO v_other_goal_id;
  IF (SELECT count(*) FROM public.savings_goals LIMIT 1) <> 1 THEN
    RAISE EXCEPTION 'assertion_failed: second member cannot read only their own goal';
  END IF;
  PERFORM set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);
  IF (SELECT count(*) FROM public.savings_goals LIMIT 1) <> 0 THEN
    RAISE EXCEPTION 'assertion_failed: outsider can read another member savings goals';
  END IF;
  UPDATE public.savings_goals SET target_cents = 1 WHERE id = v_other_goal_id;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 0 THEN RAISE EXCEPTION 'assertion_failed: outsider changed another member goal'; END IF;
  DELETE FROM public.savings_goals WHERE id = v_other_goal_id;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 0 THEN RAISE EXCEPTION 'assertion_failed: outsider deleted another member goal'; END IF;

  PERFORM set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
  IF (SELECT count(*) FROM public.savings_goals LIMIT 1) <> 1 THEN
    RAISE EXCEPTION 'assertion_failed: owner sees another member savings goal or not their own';
  END IF;
  UPDATE public.savings_goals SET target_cents = 1 WHERE id = v_other_goal_id;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 0 THEN RAISE EXCEPTION 'assertion_failed: owner changed another member goal'; END IF;
  DELETE FROM public.savings_goals WHERE id = v_goal_id;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN RAISE EXCEPTION 'assertion_failed: owner could not delete their own goal'; END IF;

  SELECT COALESCE(sum(balance_cents), 0)::bigint INTO v_balance_after
  FROM public.v_balances
  WHERE account_id IN ('30000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000002')
  LIMIT 1;
  SELECT count(*) INTO v_entries_after FROM public.ledger_entries LIMIT 1;
  SELECT count(*) INTO v_legs_after FROM public.ledger_legs LIMIT 1;
  IF v_balance_after <> v_balance_before OR v_entries_after <> v_entries_before OR v_legs_after <> v_legs_before THEN
    RAISE EXCEPTION 'assertion_failed: savings-goal CRUD changed ledger entries, legs, or derived balances';
  END IF;
  SET CONSTRAINTS ALL IMMEDIATE;
  SET CONSTRAINTS ALL DEFERRED;
END;
$rls_test$;

RESET ROLE;
ROLLBACK;
