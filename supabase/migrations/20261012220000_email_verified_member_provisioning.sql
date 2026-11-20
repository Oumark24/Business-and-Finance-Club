-- Public email/password accounts receive club access only after Supabase Auth
-- confirms the email. Provisioning is part of the confirmation transaction.
-- The client cannot choose the club, role, account kinds, or starting balance.

CREATE SCHEMA IF NOT EXISTS club_private;
REVOKE ALL ON SCHEMA club_private FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE club_private.initial_admin_bootstrap (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  owner_email text NOT NULL,
  code_salt bytea NOT NULL,
  code_hash bytea NOT NULL,
  failed_attempts integer NOT NULL DEFAULT 0 CHECK (failed_attempts BETWEEN 0 AND 5),
  consumed_at timestamptz,
  consumed_by uuid REFERENCES public.members (id) ON DELETE RESTRICT,
  CHECK ((consumed_at IS NULL) = (consumed_by IS NULL))
);
REVOKE ALL ON TABLE club_private.initial_admin_bootstrap FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON TABLE club_private.initial_admin_bootstrap IS
  'Private one-time bootstrap verifier; populated by a trusted operator and consumed with the first admin grant.';

CREATE OR REPLACE FUNCTION public.provision_member_after_email_confirmation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_club_id uuid;
  v_club_count bigint;
  v_display_name text;
BEGIN
  SELECT pg_catalog.count(*)
  INTO v_club_count
  FROM public.clubs AS c
  WHERE c.name = 'Business & Finance Club';

  IF v_club_count <> 1 THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'target_club_unavailable';
  END IF;

  SELECT c.id
  INTO v_club_id
  FROM public.clubs AS c
  WHERE c.name = 'Business & Finance Club'
  ORDER BY c.created_at, c.id
  LIMIT 1;

  v_display_name := NULLIF(pg_catalog.btrim(NEW.raw_user_meta_data ->> 'display_name'), '');
  IF v_display_name IS NULL THEN
    v_display_name := NULLIF(pg_catalog.split_part(COALESCE(NEW.email, ''), '@', 1), '');
  END IF;
  v_display_name := pg_catalog.left(COALESCE(v_display_name, 'Member'), 80);

  INSERT INTO public.members (id, club_id, display_name, role)
  VALUES (NEW.id, v_club_id, v_display_name, 'member')
  ON CONFLICT (id) DO NOTHING;

  -- Unique(member_id, kind) plus ON CONFLICT makes retries harmless. No ledger
  -- entries or legs are created, so these accounts start at exactly zero.
  INSERT INTO public.accounts (club_id, member_id, kind, system_code)
  VALUES
    (v_club_id, NEW.id, 'wallet', NULL),
    (v_club_id, NEW.id, 'savings', NULL)
  ON CONFLICT (member_id, kind) DO NOTHING;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.provision_member_after_email_confirmation()
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION public.provision_member_after_email_confirmation() IS
  'Trusted trigger-only provisioning after email verification; fixes club and role and creates no ledger balance.';

CREATE OR REPLACE FUNCTION public.rpc_claim_initial_admin(p_code text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_email text;
  v_email_confirmed boolean;
  v_club_id uuid;
  v_admin_count bigint;
  v_owner_email text;
  v_code_salt bytea;
  v_code_hash bytea;
  v_failed_attempts integer;
  v_consumed_at timestamptz;
  v_rows_changed integer;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '28000', MESSAGE = 'unauthenticated';
  END IF;
  IF p_code IS NULL OR pg_catalog.char_length(p_code) > 128 THEN
    RETURN false;
  END IF;

  SELECT u.email, (u.email_confirmed_at IS NOT NULL)
  INTO v_email, v_email_confirmed
  FROM auth.users AS u
  WHERE u.id = v_actor
  LIMIT 1;
  IF NOT FOUND OR NOT v_email_confirmed THEN
    RETURN false;
  END IF;

  SELECT m.club_id
  INTO v_club_id
  FROM public.members AS m
  WHERE m.id = v_actor AND m.role = 'member'
  LIMIT 1;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  -- Serialize the first-admin claim against other claim attempts and role RPCs.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('mh-orbs-initial-admin-claim', 0)
  );
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('mh-orbs-role-management:' || v_club_id::text, 0)
  );

  SELECT pg_catalog.count(*)
  INTO v_admin_count
  FROM public.members AS m
  WHERE m.role = 'admin';
  IF v_admin_count <> 0 THEN
    RETURN false;
  END IF;

  SELECT b.owner_email, b.code_salt, b.code_hash, b.failed_attempts, b.consumed_at
  INTO v_owner_email, v_code_salt, v_code_hash, v_failed_attempts, v_consumed_at
  FROM club_private.initial_admin_bootstrap AS b
  WHERE b.singleton
  LIMIT 1
  FOR UPDATE;
  IF NOT FOUND OR v_consumed_at IS NOT NULL OR v_failed_attempts >= 5
      OR pg_catalog.lower(v_email) IS DISTINCT FROM pg_catalog.lower(v_owner_email) THEN
    RETURN false;
  END IF;

  IF pg_catalog.sha256(v_code_salt || pg_catalog.convert_to(p_code, 'UTF8')) IS DISTINCT FROM v_code_hash THEN
    UPDATE club_private.initial_admin_bootstrap AS b
    SET failed_attempts = b.failed_attempts + 1
    WHERE b.singleton AND b.consumed_at IS NULL AND b.failed_attempts < 5;
    RETURN false;
  END IF;

  UPDATE public.members AS m
  SET role = 'admin'
  WHERE m.id = v_actor AND m.club_id = v_club_id AND m.role = 'member';
  GET DIAGNOSTICS v_rows_changed = ROW_COUNT;
  IF v_rows_changed <> 1 THEN
    RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'admin_claim_conflict';
  END IF;

  UPDATE club_private.initial_admin_bootstrap AS b
  SET consumed_at = now(),
      consumed_by = v_actor,
      code_hash = pg_catalog.decode(pg_catalog.repeat('00', 32), 'hex')
  WHERE b.singleton AND b.consumed_at IS NULL AND b.failed_attempts < 5;
  GET DIAGNOSTICS v_rows_changed = ROW_COUNT;
  IF v_rows_changed <> 1 THEN
    RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'admin_claim_conflict';
  END IF;

  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.rpc_claim_initial_admin(text)
  FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_claim_initial_admin(text) TO authenticated;
COMMENT ON FUNCTION public.rpc_claim_initial_admin(text) IS
  'Atomically grants the sole first admin to the pre-authorized, verified owner using the private one-time bootstrap verifier.';

CREATE TRIGGER auth_user_email_confirmed_member_provisioning
AFTER UPDATE OF email_confirmed_at ON auth.users
FOR EACH ROW
WHEN (OLD.email_confirmed_at IS NULL AND NEW.email_confirmed_at IS NOT NULL)
EXECUTE FUNCTION public.provision_member_after_email_confirmation();
