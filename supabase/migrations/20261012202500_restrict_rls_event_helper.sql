-- Keep the project's automatic RLS policy helper as a database event-trigger
-- function only. It is a SECURITY DEFINER function with default PUBLIC EXECUTE,
-- which made it appear callable through the exposed public API. Revoking ACLs
-- does not remove the ensure_rls event trigger or change its DDL behavior.
-- The guard keeps this migration portable to clean local Supabase instances
-- where the project-specific helper has not been installed.
DO $migration$
BEGIN
  IF to_regprocedure('public.rls_auto_enable()') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL PRIVILEGES ON FUNCTION public.rls_auto_enable() FROM PUBLIC';
    EXECUTE 'REVOKE ALL PRIVILEGES ON FUNCTION public.rls_auto_enable() FROM anon, authenticated, service_role';
  END IF;
END;
$migration$;
