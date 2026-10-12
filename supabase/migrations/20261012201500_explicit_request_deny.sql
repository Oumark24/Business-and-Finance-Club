-- processed_requests is internal idempotency state. Keep RLS fail-closed for
-- client roles even if table grants are changed accidentally in a later task.
CREATE POLICY processed_requests_deny_all
  ON public.processed_requests
  FOR ALL TO anon, authenticated
  USING (false)
  WITH CHECK (false);
