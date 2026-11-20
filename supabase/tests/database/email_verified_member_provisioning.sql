-- Rollback-only integration test; run only on a disposable/local Supabase DB.
BEGIN;

DO $email_verified_member_provisioning_tests$
DECLARE
  v_user_id uuid := gen_random_uuid();
  v_email text := 'provision-test-' || gen_random_uuid()::text || '@example.invalid';
  v_club_id uuid;
  v_member_count bigint;
  v_account_count bigint;
  v_wallet_count bigint;
  v_savings_count bigint;
  v_role text;
  v_member_club_id uuid;
  v_failed_attempts integer;
  v_consumed_at timestamptz;
BEGIN
  IF has_function_privilege('anon', 'public.provision_member_after_email_confirmation()', 'EXECUTE')
      OR has_function_privilege('authenticated', 'public.provision_member_after_email_confirmation()', 'EXECUTE')
      OR has_function_privilege('service_role', 'public.provision_member_after_email_confirmation()', 'EXECUTE') THEN
    RAISE EXCEPTION 'assertion_failed: provisioning trigger function is callable by an API role';
  END IF;
  IF has_function_privilege('anon', 'public.rpc_claim_initial_admin(text)', 'EXECUTE')
      OR has_function_privilege('service_role', 'public.rpc_claim_initial_admin(text)', 'EXECUTE')
      OR NOT has_function_privilege('authenticated', 'public.rpc_claim_initial_admin(text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'assertion_failed: initial-admin RPC grants are incorrect';
  END IF;

  IF (SELECT count(*) FROM public.clubs WHERE name = 'Business & Finance Club' LIMIT 1) <> 1 THEN
    RAISE EXCEPTION 'assertion_failed: expected exactly one target club';
  END IF;
  SELECT id INTO v_club_id
  FROM public.clubs
  WHERE name = 'Business & Finance Club'
  LIMIT 1;

  INSERT INTO auth.users (
    id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) VALUES (
    v_user_id, 'authenticated', 'authenticated', v_email, '', NULL,
    '{}'::jsonb,
    jsonb_build_object('display_name', 'Signup Test', 'requested_role', 'admin', 'role', 'admin', 'club_id', gen_random_uuid()::text),
    now(), now()
  );

  IF EXISTS (SELECT 1 FROM public.members WHERE id = v_user_id LIMIT 1)
      OR EXISTS (SELECT 1 FROM public.accounts WHERE member_id = v_user_id LIMIT 1) THEN
    RAISE EXCEPTION 'assertion_failed: unverified user was provisioned';
  END IF;

  UPDATE auth.users SET email_confirmed_at = now() WHERE id = v_user_id;

  SELECT count(*) INTO v_member_count
  FROM public.members
  WHERE id = v_user_id
  LIMIT 1;
  SELECT role, club_id INTO v_role, v_member_club_id
  FROM public.members
  WHERE id = v_user_id
  LIMIT 1;
  IF v_member_count <> 1 OR v_role <> 'member' OR v_member_club_id <> v_club_id THEN
    RAISE EXCEPTION 'assertion_failed: verified user did not get exactly one fixed-club member role';
  END IF;

  SELECT count(*), count(*) FILTER (WHERE kind = 'wallet'), count(*) FILTER (WHERE kind = 'savings')
  INTO v_account_count, v_wallet_count, v_savings_count
  FROM public.accounts
  WHERE member_id = v_user_id
  LIMIT 1;
  IF v_account_count <> 2 OR v_wallet_count <> 1 OR v_savings_count <> 1 THEN
    RAISE EXCEPTION 'assertion_failed: verified user did not get exactly one wallet and one savings account';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.accounts AS a
    LEFT JOIN public.v_balances AS b ON b.account_id = a.id
    WHERE a.member_id = v_user_id AND COALESCE(b.balance_cents, 0) <> 0
    LIMIT 1
  ) THEN
    RAISE EXCEPTION 'assertion_failed: new accounts were not zero balance';
  END IF;

  -- Seed a disposable test verifier with a different permitted address. Even a
  -- correct test code cannot grant admin to an email that is not on that record.
  WITH salt AS (
    SELECT pg_catalog.convert_to(gen_random_uuid()::text, 'UTF8') AS value
    LIMIT 1
  )
  INSERT INTO club_private.initial_admin_bootstrap (
    singleton, owner_email, code_salt, code_hash, failed_attempts, consumed_at, consumed_by
  )
  SELECT true, 'owner-only@example.invalid', salt.value,
         pg_catalog.sha256(salt.value || pg_catalog.convert_to('test-code', 'UTF8')),
         0, NULL, NULL
  FROM salt
  ON CONFLICT (singleton) DO UPDATE
  SET owner_email = EXCLUDED.owner_email,
      code_salt = EXCLUDED.code_salt,
      code_hash = EXCLUDED.code_hash,
      failed_attempts = 0,
      consumed_at = NULL,
      consumed_by = NULL;

  PERFORM pg_catalog.set_config('request.jwt.claim.sub', v_user_id::text, true);
  PERFORM pg_catalog.set_config('request.jwt.claims', json_build_object('sub', v_user_id, 'role', 'authenticated', 'email', v_email)::text, true);
  IF public.rpc_claim_initial_admin('test-code') THEN
    RAISE EXCEPTION 'assertion_failed: unapproved verified user claimed admin with the correct test code';
  END IF;
  SELECT failed_attempts, consumed_at
  INTO v_failed_attempts, v_consumed_at
  FROM club_private.initial_admin_bootstrap
  WHERE singleton
  LIMIT 1;
  IF v_failed_attempts <> 0 OR v_consumed_at IS NOT NULL THEN
    RAISE EXCEPTION 'assertion_failed: an unapproved email consumed or modified the bootstrap verifier';
  END IF;

  -- Repeated confirmation updates must not create another member or account.
  UPDATE auth.users SET email_confirmed_at = email_confirmed_at + interval '1 second'
  WHERE id = v_user_id;
  IF (SELECT count(*) FROM public.members WHERE id = v_user_id LIMIT 1) <> 1
      OR (SELECT count(*) FROM public.accounts WHERE member_id = v_user_id LIMIT 1) <> 2 THEN
    RAISE EXCEPTION 'assertion_failed: repeated confirmation created duplicate rows';
  END IF;
END;
$email_verified_member_provisioning_tests$;

ROLLBACK;
