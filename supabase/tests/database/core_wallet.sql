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
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);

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
  SET CONSTRAINTS ALL IMMEDIATE;
  SET CONSTRAINTS ALL DEFERRED;
END;
$rls_test$;

RESET ROLE;
ROLLBACK;
