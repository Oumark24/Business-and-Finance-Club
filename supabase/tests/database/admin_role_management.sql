-- Run only against a disposable/local or otherwise approved test database as a
-- trusted database owner. All Auth/member/audit fixtures are rolled back below.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/database/admin_role_management.sql

BEGIN;

INSERT INTO auth.users (id, aud, role, email, email_confirmed_at, created_at, updated_at)
VALUES
  ('11000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'role-admin-test@example.invalid', now(), now(), now()),
  ('11000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'role-member-test@example.invalid', now(), now(), now()),
  ('11000000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'role-outsider-test@example.invalid', now(), now(), now());

INSERT INTO public.clubs (id, name)
VALUES
  ('21000000-0000-4000-8000-000000000001', 'Rollback-only role test club'),
  ('21000000-0000-4000-8000-000000000002', 'Rollback-only other club');

INSERT INTO public.members (id, club_id, display_name, role)
VALUES
  ('11000000-0000-4000-8000-000000000001', '21000000-0000-4000-8000-000000000001', 'Role Test Admin', 'admin'),
  ('11000000-0000-4000-8000-000000000002', '21000000-0000-4000-8000-000000000001', 'Role Test Member', 'member'),
  ('11000000-0000-4000-8000-000000000003', '21000000-0000-4000-8000-000000000002', 'Role Test Outsider', 'admin');

DO $admin_role_tests$
DECLARE
  v_count bigint;
  v_role text;
BEGIN
  IF has_function_privilege('anon', 'public.rpc_admin_list_members()', 'EXECUTE')
      OR has_function_privilege('anon', 'public.rpc_admin_change_member_role(uuid,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'assertion_failed: admin RPC is executable by anon or PUBLIC';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.rpc_admin_list_members()', 'EXECUTE')
      OR NOT has_function_privilege('authenticated', 'public.rpc_admin_change_member_role(uuid,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'assertion_failed: authenticated role cannot execute guarded RPCs';
  END IF;
  IF has_table_privilege('authenticated', 'public.member_role_audit', 'SELECT')
      OR has_table_privilege('authenticated', 'public.member_role_audit', 'INSERT')
      OR has_table_privilege('authenticated', 'public.members', 'UPDATE') THEN
    RAISE EXCEPTION 'assertion_failed: client can directly read audit or update member roles';
  END IF;

  -- A non-admin can neither list membership nor change another member's role.
  PERFORM set_config('request.jwt.claim.sub', '11000000-0000-4000-8000-000000000002', true);
  BEGIN
    PERFORM * FROM public.rpc_admin_list_members();
    RAISE EXCEPTION 'assertion_failed: non-admin listed members';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'admin_required' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM * FROM public.rpc_admin_change_member_role(
      '11000000-0000-4000-8000-000000000001', 'member'
    );
    RAISE EXCEPTION 'assertion_failed: non-admin changed a role';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'admin_required' THEN RAISE; END IF;
  END;

  -- The sole admin cannot be demoted through any role update path.
  BEGIN
    UPDATE public.members SET role = 'member'
    WHERE id = '11000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'assertion_failed: last admin demotion succeeded';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'last_admin' THEN RAISE; END IF;
  END;
  SELECT m.role INTO v_role FROM public.members AS m
  WHERE m.id = '11000000-0000-4000-8000-000000000001' LIMIT 1;
  IF v_role <> 'admin' THEN
    RAISE EXCEPTION 'assertion_failed: last admin role changed';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', '11000000-0000-4000-8000-000000000001', true);
  SELECT count(*) INTO v_count
  FROM public.rpc_admin_list_members() LIMIT 1;
  IF v_count <> 2 THEN
    RAISE EXCEPTION 'assertion_failed: admin list is not restricted to the caller club';
  END IF;

  -- Self-role changes are always blocked, including an attempted self-promotion.
  BEGIN
    PERFORM * FROM public.rpc_admin_change_member_role(
      '11000000-0000-4000-8000-000000000001', 'officer'
    );
    RAISE EXCEPTION 'assertion_failed: self-role change succeeded';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'self_role_change' THEN RAISE; END IF;
  END;

  -- Cross-club target IDs are not manageable by this club's admin.
  BEGIN
    PERFORM * FROM public.rpc_admin_change_member_role(
      '11000000-0000-4000-8000-000000000003', 'member'
    );
    RAISE EXCEPTION 'assertion_failed: cross-club role change succeeded';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'member_not_in_club' THEN RAISE; END IF;
  END;

  -- Exercise member -> officer -> admin -> treasurer, including demotion of
  -- another admin while preserving the actor as the club's remaining admin.
  PERFORM * FROM public.rpc_admin_change_member_role(
    '11000000-0000-4000-8000-000000000002', 'officer'
  );
  PERFORM * FROM public.rpc_admin_change_member_role(
    '11000000-0000-4000-8000-000000000002', 'admin'
  );
  PERFORM * FROM public.rpc_admin_change_member_role(
    '11000000-0000-4000-8000-000000000002', 'treasurer'
  );

  SELECT m.role INTO v_role FROM public.members AS m
  WHERE m.id = '11000000-0000-4000-8000-000000000002' LIMIT 1;
  IF v_role <> 'treasurer' THEN
    RAISE EXCEPTION 'assertion_failed: valid role change did not persist';
  END IF;

  SELECT count(*) INTO v_count
  FROM public.member_role_audit AS a
  WHERE a.club_id = '21000000-0000-4000-8000-000000000001'
    AND a.actor_id = '11000000-0000-4000-8000-000000000001'
    AND a.target_id = '11000000-0000-4000-8000-000000000002'
    AND a.previous_role IS DISTINCT FROM a.new_role
  LIMIT 1;
  IF v_count <> 3 THEN
    RAISE EXCEPTION 'assertion_failed: role changes were not fully audited';
  END IF;

  -- A same-role request is a no-op and does not create an audit event.
  PERFORM * FROM public.rpc_admin_change_member_role(
    '11000000-0000-4000-8000-000000000002', 'treasurer'
  );
  SELECT count(*) INTO v_count FROM public.member_role_audit AS a
  WHERE a.target_id = '11000000-0000-4000-8000-000000000002' LIMIT 1;
  IF v_count <> 3 THEN
    RAISE EXCEPTION 'assertion_failed: no-op role request created an audit row';
  END IF;
END;
$admin_role_tests$;

ROLLBACK;
