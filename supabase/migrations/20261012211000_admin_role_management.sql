-- Admin-only member role management for MH Orbs.
-- Client roles cannot read or write the role audit through a table API; routine
-- role changes are exposed only through the guarded SECURITY DEFINER RPC below.

CREATE TABLE public.member_role_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  club_id uuid NOT NULL REFERENCES public.clubs (id) ON DELETE RESTRICT,
  actor_id uuid REFERENCES public.members (id) ON DELETE RESTRICT,
  target_id uuid NOT NULL REFERENCES public.members (id) ON DELETE RESTRICT,
  previous_role text NOT NULL CHECK (previous_role IN ('member', 'officer', 'admin', 'treasurer')),
  new_role text NOT NULL CHECK (new_role IN ('member', 'officer', 'admin', 'treasurer')),
  change_source text NOT NULL CHECK (change_source IN ('admin_rpc', 'trusted_operator')),
  changed_at timestamptz NOT NULL DEFAULT now(),
  CHECK (previous_role <> new_role),
  CHECK (actor_id IS NULL OR actor_id <> target_id)
);

CREATE INDEX member_role_audit_club_changed_idx
  ON public.member_role_audit (club_id, changed_at DESC);

ALTER TABLE public.member_role_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.member_role_audit FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.guard_last_admin_role_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF OLD.role = 'admin' AND NEW.role <> 'admin' THEN
    -- Serialize admin-removal attempts in a club, including trusted SQL updates.
    PERFORM pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended('mh-orbs-role-management:' || OLD.club_id::text, 0)
    );
    IF NOT EXISTS (
      SELECT 1
      FROM public.members AS m
      WHERE m.club_id = OLD.club_id
        AND m.role = 'admin'
        AND m.id <> OLD.id
    ) THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'last_admin';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_last_admin_role_change() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER members_guard_last_admin_role_change
  BEFORE UPDATE OF role ON public.members
  FOR EACH ROW
  WHEN (OLD.role IS DISTINCT FROM NEW.role)
  EXECUTE FUNCTION public.guard_last_admin_role_change();

CREATE OR REPLACE FUNCTION public.record_member_role_audit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor uuid := auth.uid();
BEGIN
  INSERT INTO public.member_role_audit (
    club_id, actor_id, target_id, previous_role, new_role, change_source
  ) VALUES (
    NEW.club_id, v_actor, NEW.id, OLD.role, NEW.role,
    CASE WHEN v_actor IS NULL THEN 'trusted_operator' ELSE 'admin_rpc' END
  );
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.record_member_role_audit() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER members_record_role_audit
  AFTER UPDATE OF role ON public.members
  FOR EACH ROW
  WHEN (OLD.role IS DISTINCT FROM NEW.role)
  EXECUTE FUNCTION public.record_member_role_audit();

CREATE OR REPLACE FUNCTION public.rpc_admin_list_members()
RETURNS TABLE (member_id uuid, display_name text, member_role text, created_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_club_id uuid;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '28000', MESSAGE = 'unauthenticated';
  END IF;

  SELECT m.club_id INTO v_club_id
  FROM public.members AS m
  WHERE m.id = v_actor AND m.role = 'admin'
  LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'admin_required';
  END IF;

  RETURN QUERY
  SELECT m.id, m.display_name, m.role, m.created_at
  FROM public.members AS m
  WHERE m.club_id = v_club_id
  ORDER BY m.display_name, m.id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.rpc_admin_change_member_role(
  p_member_id uuid,
  p_new_role text
)
RETURNS TABLE (member_id uuid, previous_role text, new_role text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_club_id uuid;
  v_target_club_id uuid;
  v_previous_role text;
  v_admin_count bigint;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '28000', MESSAGE = 'unauthenticated';
  END IF;

  SELECT m.club_id INTO v_club_id
  FROM public.members AS m
  WHERE m.id = v_actor AND m.role = 'admin'
  LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'admin_required';
  END IF;

  IF p_member_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_member_id';
  END IF;
  IF p_new_role IS NULL OR p_new_role NOT IN ('member', 'officer', 'admin', 'treasurer') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_member_role';
  END IF;
  IF p_member_id = v_actor THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'self_role_change';
  END IF;

  -- Serialize all role changes within a club. Recheck actor authorization after
  -- taking the lock so an admin demoted while waiting cannot continue.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('mh-orbs-role-management:' || v_club_id::text, 0)
  );
  SELECT m.club_id INTO v_club_id
  FROM public.members AS m
  WHERE m.id = v_actor AND m.role = 'admin'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'admin_required';
  END IF;

  SELECT m.club_id, m.role INTO v_target_club_id, v_previous_role
  FROM public.members AS m
  WHERE m.id = p_member_id
  LIMIT 1
  FOR UPDATE;
  IF NOT FOUND OR v_target_club_id IS DISTINCT FROM v_club_id THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'member_not_in_club';
  END IF;

  IF v_previous_role = p_new_role THEN
    RETURN QUERY SELECT p_member_id, v_previous_role, p_new_role;
    RETURN;
  END IF;

  IF v_previous_role = 'admin' AND p_new_role <> 'admin' THEN
    SELECT count(*) INTO v_admin_count
    FROM public.members AS m
    WHERE m.club_id = v_club_id AND m.role = 'admin';
    IF v_admin_count <= 1 THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'last_admin';
    END IF;
  END IF;

  UPDATE public.members AS m
  SET role = p_new_role
  WHERE m.id = p_member_id AND m.club_id = v_club_id;

  RETURN QUERY SELECT p_member_id, v_previous_role, p_new_role;
END;
$function$;

REVOKE ALL ON FUNCTION public.rpc_admin_list_members() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rpc_admin_change_member_role(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_admin_list_members() TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_admin_change_member_role(uuid, text) TO authenticated;
