-- Member-owned savings targets are metadata only; progress is derived by the
-- client from v_balances for the member's savings account. No saved balance,
-- ledger entry, account, or financial write path is created here.
CREATE TABLE public.savings_goals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id uuid NOT NULL DEFAULT auth.uid()
    REFERENCES public.members (id) ON DELETE CASCADE,
  goal_name text NOT NULL
    CHECK (char_length(btrim(goal_name)) BETWEEN 1 AND 80),
  target_cents bigint NOT NULL
    CHECK (target_cents BETWEEN 1 AND 9007199254740991),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX savings_goals_member_created_idx
  ON public.savings_goals (member_id, created_at DESC);

ALTER TABLE public.savings_goals ENABLE ROW LEVEL SECURITY;

CREATE POLICY savings_goals_select_owner
  ON public.savings_goals FOR SELECT TO authenticated
  USING (member_id = (SELECT auth.uid()));
CREATE POLICY savings_goals_insert_owner
  ON public.savings_goals FOR INSERT TO authenticated
  WITH CHECK (member_id = (SELECT auth.uid()));
CREATE POLICY savings_goals_update_owner
  ON public.savings_goals FOR UPDATE TO authenticated
  USING (member_id = (SELECT auth.uid()))
  WITH CHECK (member_id = (SELECT auth.uid()));
CREATE POLICY savings_goals_delete_owner
  ON public.savings_goals FOR DELETE TO authenticated
  USING (member_id = (SELECT auth.uid()));
CREATE POLICY savings_goals_deny_anon
  ON public.savings_goals FOR ALL TO anon
  USING (false) WITH CHECK (false);

CREATE OR REPLACE FUNCTION public.touch_savings_goal_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.touch_savings_goal_updated_at()
  FROM PUBLIC, anon, authenticated;

CREATE TRIGGER savings_goals_touch_updated_at
  BEFORE UPDATE ON public.savings_goals
  FOR EACH ROW EXECUTE FUNCTION public.touch_savings_goal_updated_at();

-- Clients may only supply/edit the goal name and target. Ownership is derived
-- from auth.uid() by the column default and cannot be reassigned by a client.
REVOKE ALL ON TABLE public.savings_goals FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON TABLE public.savings_goals TO authenticated;
GRANT INSERT (goal_name, target_cents)
  ON TABLE public.savings_goals TO authenticated;
GRANT UPDATE (goal_name, target_cents)
  ON TABLE public.savings_goals TO authenticated;

COMMENT ON TABLE public.savings_goals IS
  'Owner-scoped savings targets only; progress is derived from ledger balances and goal CRUD never writes financial records.';
