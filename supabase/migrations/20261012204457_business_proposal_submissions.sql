-- Student-facing business proposal intake for MH Orbs.
-- Proposals are non-financial, owned by one member, and start as submitted.
-- No business, product, wallet, balance, inventory, or user is created here.
-- Club-leader review and status changes are intentionally deferred.

CREATE TABLE public.business_proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id uuid NOT NULL,
  club_id uuid NOT NULL,
  business_name text NOT NULL
    CHECK (char_length(btrim(business_name)) BETWEEN 2 AND 80),
  category text NOT NULL
    CHECK (category IN ('product', 'service', 'digital', 'community', 'other')),
  problem_statement text NOT NULL
    CHECK (char_length(btrim(problem_statement)) BETWEEN 20 AND 1000),
  offering text NOT NULL
    CHECK (char_length(btrim(offering)) BETWEEN 20 AND 1200),
  operating_plan text NOT NULL
    CHECK (char_length(btrim(operating_plan)) BETWEEN 20 AND 1500),
  status text NOT NULL DEFAULT 'submitted'
    CHECK (status IN ('submitted', 'under_review', 'approved', 'changes_requested', 'declined')),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (member_id, club_id)
    REFERENCES public.members (id, club_id) ON DELETE RESTRICT
);

CREATE INDEX business_proposals_member_created_idx
  ON public.business_proposals (member_id, created_at DESC);

ALTER TABLE public.business_proposals ENABLE ROW LEVEL SECURITY;

CREATE POLICY business_proposals_select_owner
  ON public.business_proposals FOR SELECT TO authenticated
  USING (member_id = (SELECT auth.uid()));

-- Explicit RLS denials protect against accidental table grants in a later change.
CREATE POLICY business_proposals_deny_anon
  ON public.business_proposals FOR ALL TO anon
  USING (false) WITH CHECK (false);
CREATE POLICY business_proposals_deny_insert
  ON public.business_proposals FOR INSERT TO authenticated
  WITH CHECK (false);
CREATE POLICY business_proposals_deny_update
  ON public.business_proposals FOR UPDATE TO authenticated
  USING (false) WITH CHECK (false);
CREATE POLICY business_proposals_deny_delete
  ON public.business_proposals FOR DELETE TO authenticated
  USING (false);

REVOKE ALL ON TABLE public.business_proposals FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.business_proposals TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_submit_business_proposal(
  p_business_name text,
  p_category text,
  p_problem_statement text,
  p_offering text,
  p_operating_plan text
)
RETURNS TABLE (proposal_id uuid, proposal_status text, submitted_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_club_id uuid;
  v_business_name text := btrim(COALESCE(p_business_name, ''));
  v_category text := lower(btrim(COALESCE(p_category, '')));
  v_problem_statement text := btrim(COALESCE(p_problem_statement, ''));
  v_offering text := btrim(COALESCE(p_offering, ''));
  v_operating_plan text := btrim(COALESCE(p_operating_plan, ''));
  v_proposal_id uuid;
  v_proposal_status text;
  v_submitted_at timestamptz;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '28000', MESSAGE = 'unauthenticated';
  END IF;
  IF char_length(v_business_name) NOT BETWEEN 2 AND 80 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_business_name';
  END IF;
  IF v_category NOT IN ('product', 'service', 'digital', 'community', 'other') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_proposal_category';
  END IF;
  IF char_length(v_problem_statement) NOT BETWEEN 20 AND 1000 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_problem_statement';
  END IF;
  IF char_length(v_offering) NOT BETWEEN 20 AND 1200 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_proposal_offering';
  END IF;
  IF char_length(v_operating_plan) NOT BETWEEN 20 AND 1500 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_operating_plan';
  END IF;

  SELECT m.club_id INTO v_club_id
  FROM public.members AS m
  WHERE m.id = v_actor;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '28000', MESSAGE = 'no_membership';
  END IF;

  INSERT INTO public.business_proposals AS proposal (
    member_id, club_id, business_name, category,
    problem_statement, offering, operating_plan
  ) VALUES (
    v_actor, v_club_id, v_business_name, v_category,
    v_problem_statement, v_offering, v_operating_plan
  )
  RETURNING proposal.id, proposal.status, proposal.created_at
    INTO v_proposal_id, v_proposal_status, v_submitted_at;

  RETURN QUERY SELECT v_proposal_id, v_proposal_status, v_submitted_at;
END;
$function$;

REVOKE ALL ON FUNCTION public.rpc_submit_business_proposal(text, text, text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_submit_business_proposal(text, text, text, text, text)
  TO authenticated;

COMMENT ON TABLE public.business_proposals IS
  'Non-financial student business proposals; student clients can read their own rows and submit only through rpc_submit_business_proposal.';
