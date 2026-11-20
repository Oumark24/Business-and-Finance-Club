-- First backend slice for MH Orbs.
-- This migration intentionally creates schema only: no club, member, account,
-- invitation, or demo/student data is seeded and no public enrollment path exists.
-- Member/account provisioning remains a trusted operator action until an
-- invite-only onboarding flow is designed and reviewed.

CREATE TABLE public.clubs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.members (
  id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  club_id uuid NOT NULL REFERENCES public.clubs (id) ON DELETE RESTRICT,
  display_name text NOT NULL CHECK (char_length(btrim(display_name)) BETWEEN 1 AND 80),
  role text NOT NULL DEFAULT 'member'
    CHECK (role IN ('member', 'officer', 'admin', 'treasurer')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, club_id)
);

CREATE TABLE public.accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  club_id uuid NOT NULL REFERENCES public.clubs (id) ON DELETE RESTRICT,
  member_id uuid,
  kind text NOT NULL CHECK (kind IN ('wallet', 'savings', 'system')),
  system_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, club_id),
  UNIQUE (member_id, kind),
  FOREIGN KEY (member_id, club_id)
    REFERENCES public.members (id, club_id) ON DELETE RESTRICT,
  CHECK (
    (kind = 'system' AND member_id IS NULL AND system_code IS NOT NULL
      AND char_length(btrim(system_code)) BETWEEN 1 AND 80)
    OR
    (kind IN ('wallet', 'savings') AND member_id IS NOT NULL AND system_code IS NULL)
  )
);

CREATE UNIQUE INDEX accounts_system_code_per_club
  ON public.accounts (club_id, system_code) WHERE kind = 'system';

CREATE INDEX accounts_member_club_idx ON public.accounts (member_id, club_id);

CREATE TABLE public.ledger_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  club_id uuid NOT NULL REFERENCES public.clubs (id) ON DELETE RESTRICT,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  kind text NOT NULL CHECK (kind IN ('transfer', 'move')),
  memo text NOT NULL CHECK (char_length(memo) BETWEEN 1 AND 240),
  created_by uuid NOT NULL REFERENCES public.members (id) ON DELETE RESTRICT,
  UNIQUE (id, club_id)
);

CREATE INDEX ledger_entries_club_time_idx
  ON public.ledger_entries (club_id, occurred_at DESC);

CREATE TABLE public.ledger_legs (
  entry_id uuid NOT NULL,
  club_id uuid NOT NULL,
  account_id uuid NOT NULL,
  delta_cents bigint NOT NULL CHECK (delta_cents <> 0),
  PRIMARY KEY (entry_id, account_id),
  FOREIGN KEY (entry_id, club_id)
    REFERENCES public.ledger_entries (id, club_id) ON DELETE RESTRICT,
  FOREIGN KEY (account_id, club_id)
    REFERENCES public.accounts (id, club_id) ON DELETE RESTRICT
);

CREATE INDEX ledger_legs_account_entry_idx
  ON public.ledger_legs (account_id, entry_id);

CREATE TABLE public.processed_requests (
  member_id uuid NOT NULL REFERENCES public.members (id) ON DELETE RESTRICT,
  request_id uuid NOT NULL,
  operation text NOT NULL CHECK (operation IN ('transfer', 'move')),
  entry_id uuid NOT NULL UNIQUE REFERENCES public.ledger_entries (id) ON DELETE RESTRICT,
  processed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (member_id, request_id)
);

-- Balances are always derived from append-only legs. security_invoker means the
-- caller's grants/RLS on ledger_legs remain in force when reading the view.
CREATE VIEW public.v_balances
WITH (security_invoker = true)
AS
SELECT account_id, sum(delta_cents)::bigint AS balance_cents
FROM public.ledger_legs
GROUP BY account_id;

-- RLS is default-deny: only SELECT policies are defined. There are no client
-- INSERT/UPDATE/DELETE policies for identity, accounts, ledger, or requests.
ALTER TABLE public.clubs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ledger_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ledger_legs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.processed_requests ENABLE ROW LEVEL SECURITY;

CREATE POLICY clubs_select_member_club
  ON public.clubs FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.members AS m
      WHERE m.club_id = clubs.id AND m.id = (SELECT auth.uid())
    )
  );

CREATE POLICY members_select_self
  ON public.members FOR SELECT TO authenticated
  USING (id = (SELECT auth.uid()));

CREATE POLICY accounts_select_owner
  ON public.accounts FOR SELECT TO authenticated
  USING (member_id = (SELECT auth.uid()));

CREATE POLICY ledger_entries_select_participant
  ON public.ledger_entries FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.ledger_legs AS leg
      JOIN public.accounts AS account
        ON account.id = leg.account_id AND account.club_id = leg.club_id
      WHERE leg.entry_id = ledger_entries.id
        AND leg.club_id = ledger_entries.club_id
        AND account.member_id = (SELECT auth.uid())
    )
  );

CREATE POLICY ledger_legs_select_owner
  ON public.ledger_legs FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.accounts AS account
      WHERE account.id = ledger_legs.account_id
        AND account.club_id = ledger_legs.club_id
        AND account.member_id = (SELECT auth.uid())
    )
  );
-- No policy is created for processed_requests, so RLS denies all client access.

CREATE OR REPLACE FUNCTION public.reject_immutable_row()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'append_only_record';
END;
$function$;

CREATE TRIGGER ledger_entries_append_only
  BEFORE UPDATE OR DELETE ON public.ledger_entries
  FOR EACH ROW EXECUTE FUNCTION public.reject_immutable_row();

CREATE TRIGGER ledger_legs_append_only
  BEFORE UPDATE OR DELETE ON public.ledger_legs
  FOR EACH ROW EXECUTE FUNCTION public.reject_immutable_row();

CREATE TRIGGER processed_requests_append_only
  BEFORE UPDATE OR DELETE ON public.processed_requests
  FOR EACH ROW EXECUTE FUNCTION public.reject_immutable_row();

-- Deferred integrity check: at commit, every entry must have at least two
-- balanced legs, each leg must belong to the entry's club, and member accounts
-- must remain between zero and JS-safe integer cents. System clearing accounts
-- may be negative; no system account is created or funded by this migration.
CREATE OR REPLACE FUNCTION public.enforce_ledger_entry_integrity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_entry_id uuid;
  v_club_id uuid;
  v_leg_count bigint;
  v_entry_total numeric;
  v_account_id uuid;
  v_account_kind text;
  v_balance numeric;
BEGIN
  IF TG_TABLE_NAME = 'ledger_entries' THEN
    v_entry_id := NEW.id;
  ELSE
    v_entry_id := NEW.entry_id;
  END IF;

  SELECT e.club_id INTO v_club_id
  FROM public.ledger_entries AS e
  WHERE e.id = v_entry_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'ledger_entry_missing';
  END IF;

  SELECT count(*), COALESCE(sum(l.delta_cents), 0)
    INTO v_leg_count, v_entry_total
  FROM public.ledger_legs AS l
  WHERE l.entry_id = v_entry_id;

  IF v_leg_count < 2 THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'ledger_entry_needs_two_legs';
  END IF;

  IF v_entry_total <> 0 THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'ledger_entry_unbalanced';
  END IF;

  -- Lock all touched accounts in a stable order before deriving their balances.
  FOR v_account_id IN
    SELECT DISTINCT l.account_id
    FROM public.ledger_legs AS l
    WHERE l.entry_id = v_entry_id
    ORDER BY l.account_id
  LOOP
    SELECT a.kind INTO v_account_kind
    FROM public.accounts AS a
    WHERE a.id = v_account_id AND a.club_id = v_club_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'ledger_account_missing';
    END IF;

    IF v_account_kind <> 'system' THEN
      SELECT COALESCE(sum(l.delta_cents), 0) INTO v_balance
      FROM public.ledger_legs AS l
      WHERE l.account_id = v_account_id;

      IF v_balance < 0 THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'negative_member_balance';
      END IF;

      IF v_balance > 9007199254740991 THEN
        RAISE EXCEPTION USING ERRCODE = '22003', MESSAGE = 'member_balance_exceeds_safe_integer';
      END IF;
    END IF;
  END LOOP;

  RETURN NULL;
END;
$function$;

CREATE CONSTRAINT TRIGGER ledger_entry_integrity_from_entry
  AFTER INSERT ON public.ledger_entries
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.enforce_ledger_entry_integrity();

CREATE CONSTRAINT TRIGGER ledger_entry_integrity_from_leg
  AFTER INSERT ON public.ledger_legs
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.enforce_ledger_entry_integrity();

CREATE OR REPLACE FUNCTION public.rpc_transfer(
  p_to uuid,
  p_amount_cents bigint,
  p_note text,
  p_request_id uuid
)
RETURNS TABLE (entry_id uuid, sender_balance_cents bigint)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_club_id uuid;
  v_recipient_club_id uuid;
  v_from_account uuid;
  v_to_account uuid;
  v_from_balance numeric;
  v_to_balance numeric;
  v_note text;
  v_entry_id uuid;
  v_rows bigint;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '28000', MESSAGE = 'unauthenticated';
  END IF;
  IF p_request_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_request_id';
  END IF;
  IF p_amount_cents IS NULL OR p_amount_cents <= 0
      OR p_amount_cents > 9007199254740991 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_amount';
  END IF;
  IF p_to IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_recipient';
  END IF;
  IF p_to = v_actor THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'self_transfer';
  END IF;

  SELECT m.club_id INTO v_club_id
  FROM public.members AS m
  WHERE m.id = v_actor;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '28000', MESSAGE = 'no_membership';
  END IF;

  SELECT m.club_id INTO v_recipient_club_id
  FROM public.members AS m
  WHERE m.id = p_to;
  IF NOT FOUND OR v_recipient_club_id IS DISTINCT FROM v_club_id THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'recipient_not_in_club';
  END IF;

  SELECT a.id INTO v_from_account
  FROM public.accounts AS a
  WHERE a.club_id = v_club_id AND a.member_id = v_actor AND a.kind = 'wallet';
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'wallet_not_provisioned';
  END IF;

  SELECT a.id INTO v_to_account
  FROM public.accounts AS a
  WHERE a.club_id = v_club_id AND a.member_id = p_to AND a.kind = 'wallet';
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'recipient_wallet_not_provisioned';
  END IF;

  PERFORM a.id
  FROM public.accounts AS a
  WHERE a.id IN (v_from_account, v_to_account)
  ORDER BY a.id
  FOR UPDATE;

  SELECT COALESCE(sum(l.delta_cents), 0) INTO v_from_balance
  FROM public.ledger_legs AS l WHERE l.account_id = v_from_account;
  SELECT COALESCE(sum(l.delta_cents), 0) INTO v_to_balance
  FROM public.ledger_legs AS l WHERE l.account_id = v_to_account;

  IF v_from_balance < p_amount_cents THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'insufficient_funds';
  END IF;
  IF v_to_balance + p_amount_cents > 9007199254740991 THEN
    RAISE EXCEPTION USING ERRCODE = '22003', MESSAGE = 'recipient_balance_exceeds_safe_integer';
  END IF;

  v_note := left(COALESCE(NULLIF(btrim(p_note), ''), 'Member transfer'), 240);
  INSERT INTO public.ledger_entries (club_id, kind, memo, created_by)
  VALUES (v_club_id, 'transfer', v_note, v_actor)
  RETURNING id INTO v_entry_id;

  INSERT INTO public.ledger_legs (entry_id, club_id, account_id, delta_cents)
  VALUES
    (v_entry_id, v_club_id, v_from_account, -p_amount_cents),
    (v_entry_id, v_club_id, v_to_account, p_amount_cents);

  INSERT INTO public.processed_requests (member_id, request_id, operation, entry_id)
  VALUES (v_actor, p_request_id, 'transfer', v_entry_id)
  ON CONFLICT (member_id, request_id) DO NOTHING;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows = 0 THEN
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'duplicate_request';
  END IF;

  RETURN QUERY
  SELECT v_entry_id, (v_from_balance - p_amount_cents)::bigint;
END;
$function$;

CREATE OR REPLACE FUNCTION public.rpc_move(
  p_dir text,
  p_amount_cents bigint,
  p_request_id uuid
)
RETURNS TABLE (entry_id uuid, wallet_balance_cents bigint, savings_balance_cents bigint)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_club_id uuid;
  v_wallet_account uuid;
  v_savings_account uuid;
  v_source_account uuid;
  v_destination_account uuid;
  v_wallet_balance numeric;
  v_savings_balance numeric;
  v_source_balance numeric;
  v_destination_balance numeric;
  v_entry_id uuid;
  v_rows bigint;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '28000', MESSAGE = 'unauthenticated';
  END IF;
  IF p_request_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_request_id';
  END IF;
  IF p_amount_cents IS NULL OR p_amount_cents <= 0
      OR p_amount_cents > 9007199254740991 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_amount';
  END IF;
  IF p_dir IS NULL OR p_dir NOT IN ('wallet_to_savings', 'savings_to_wallet') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_direction';
  END IF;

  SELECT m.club_id INTO v_club_id
  FROM public.members AS m
  WHERE m.id = v_actor;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '28000', MESSAGE = 'no_membership';
  END IF;

  SELECT a.id INTO v_wallet_account
  FROM public.accounts AS a
  WHERE a.club_id = v_club_id AND a.member_id = v_actor AND a.kind = 'wallet';
  SELECT a.id INTO v_savings_account
  FROM public.accounts AS a
  WHERE a.club_id = v_club_id AND a.member_id = v_actor AND a.kind = 'savings';
  IF v_wallet_account IS NULL OR v_savings_account IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'member_accounts_not_provisioned';
  END IF;

  PERFORM a.id
  FROM public.accounts AS a
  WHERE a.id IN (v_wallet_account, v_savings_account)
  ORDER BY a.id
  FOR UPDATE;

  SELECT COALESCE(sum(l.delta_cents), 0) INTO v_wallet_balance
  FROM public.ledger_legs AS l WHERE l.account_id = v_wallet_account;
  SELECT COALESCE(sum(l.delta_cents), 0) INTO v_savings_balance
  FROM public.ledger_legs AS l WHERE l.account_id = v_savings_account;

  IF p_dir = 'wallet_to_savings' THEN
    v_source_account := v_wallet_account;
    v_destination_account := v_savings_account;
    v_source_balance := v_wallet_balance;
    v_destination_balance := v_savings_balance;
  ELSE
    v_source_account := v_savings_account;
    v_destination_account := v_wallet_account;
    v_source_balance := v_savings_balance;
    v_destination_balance := v_wallet_balance;
  END IF;

  IF v_source_balance < p_amount_cents THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'insufficient_funds';
  END IF;
  IF v_destination_balance + p_amount_cents > 9007199254740991 THEN
    RAISE EXCEPTION USING ERRCODE = '22003', MESSAGE = 'destination_balance_exceeds_safe_integer';
  END IF;

  INSERT INTO public.ledger_entries (club_id, kind, memo, created_by)
  VALUES (
    v_club_id,
    'move',
    CASE p_dir
      WHEN 'wallet_to_savings' THEN 'Wallet to savings'
      ELSE 'Savings to wallet'
    END,
    v_actor
  )
  RETURNING id INTO v_entry_id;

  INSERT INTO public.ledger_legs (entry_id, club_id, account_id, delta_cents)
  VALUES
    (v_entry_id, v_club_id, v_source_account, -p_amount_cents),
    (v_entry_id, v_club_id, v_destination_account, p_amount_cents);

  INSERT INTO public.processed_requests (member_id, request_id, operation, entry_id)
  VALUES (v_actor, p_request_id, 'move', v_entry_id)
  ON CONFLICT (member_id, request_id) DO NOTHING;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows = 0 THEN
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'duplicate_request';
  END IF;

  IF p_dir = 'wallet_to_savings' THEN
    v_wallet_balance := v_wallet_balance - p_amount_cents;
    v_savings_balance := v_savings_balance + p_amount_cents;
  ELSE
    v_wallet_balance := v_wallet_balance + p_amount_cents;
    v_savings_balance := v_savings_balance - p_amount_cents;
  END IF;

  RETURN QUERY
  SELECT v_entry_id, v_wallet_balance::bigint, v_savings_balance::bigint;
END;
$function$;

-- Revoke broad/default grants first; authenticated users receive only filtered
-- reads and the two RPC entry points. No client-side money table writes.
REVOKE CREATE ON SCHEMA public FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated;

GRANT USAGE ON SCHEMA public TO authenticated;
GRANT SELECT ON public.clubs, public.members, public.accounts,
  public.ledger_entries, public.ledger_legs, public.v_balances
  TO authenticated;

REVOKE ALL ON FUNCTION public.reject_immutable_row() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.enforce_ledger_entry_integrity() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rpc_transfer(uuid, bigint, text, uuid)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rpc_move(text, bigint, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_transfer(uuid, bigint, text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_move(text, bigint, uuid) TO authenticated;
