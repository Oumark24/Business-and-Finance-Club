-- Fictional, classroom-only investing slice for MH Orbs.
-- Catalog and quote values below are synthetic fixtures, not live prices or
-- securities data. No user, club, account, position, or balance is seeded.

ALTER TABLE public.clubs
  ADD COLUMN trade_fee_bps integer NOT NULL DEFAULT 50
    CHECK (trade_fee_bps BETWEEN 0 AND 9999);

ALTER TABLE public.ledger_entries
  DROP CONSTRAINT ledger_entries_kind_check,
  ADD CONSTRAINT ledger_entries_kind_check
    CHECK (kind IN ('transfer', 'move', 'trade'));

ALTER TABLE public.processed_requests
  DROP CONSTRAINT processed_requests_operation_check,
  ADD CONSTRAINT processed_requests_operation_check
    CHECK (operation IN ('transfer', 'move', 'trade'));

CREATE TABLE public.simulated_market_assets (
  symbol text PRIMARY KEY CHECK (symbol ~ '^[A-Z0-9]{2,8}$'),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 100),
  sector text NOT NULL CHECK (char_length(btrim(sector)) BETWEEN 1 AND 60),
  description text NOT NULL CHECK (char_length(btrim(description)) BETWEEN 1 AND 240)
);

CREATE TABLE public.simulated_market_quotes (
  symbol text PRIMARY KEY REFERENCES public.simulated_market_assets (symbol) ON DELETE RESTRICT,
  price_cents bigint NOT NULL CHECK (price_cents BETWEEN 1 AND 9007199254740991),
  scenario_label text NOT NULL CHECK (char_length(btrim(scenario_label)) BETWEEN 1 AND 100),
  fixture_revision integer NOT NULL DEFAULT 1 CHECK (fixture_revision > 0)
);

INSERT INTO public.simulated_market_assets (symbol, name, sector, description) VALUES
  ('ORBT', 'Orbit Learning Works', 'Education technology', 'A fictional classroom company building hands-on science learning kits.'),
  ('LUMA', 'Luma Lantern Labs', 'Clean energy', 'A fictional classroom company designing neighborhood-scale solar lights.'),
  ('VERD', 'Verdant Loop Foods', 'Consumer goods', 'A fictional classroom company making reusable food-storage products.'),
  ('PIXL', 'Pixel Harbor Studio', 'Creative technology', 'A fictional classroom company creating educational puzzle games.'),
  ('NOVA', 'Nova Foundry Robotics', 'Robotics', 'A fictional classroom company building beginner-friendly robot kits.');

-- Fixed synthetic fixtures. These are not fetched from a provider, not live,
-- and not intended to represent real securities or executable market prices.
INSERT INTO public.simulated_market_quotes (symbol, price_cents, scenario_label, fixture_revision) VALUES
  ('ORBT', 1000, 'Synthetic classroom fixture · baseline A', 1),
  ('LUMA', 725, 'Synthetic classroom fixture · baseline A', 1),
  ('VERD', 1180, 'Synthetic classroom fixture · baseline A', 1),
  ('PIXL', 460, 'Synthetic classroom fixture · baseline A', 1),
  ('NOVA', 1540, 'Synthetic classroom fixture · baseline A', 1);

CREATE TABLE public.member_positions (
  member_id uuid NOT NULL REFERENCES public.members (id) ON DELETE RESTRICT,
  symbol text NOT NULL REFERENCES public.simulated_market_assets (symbol) ON DELETE RESTRICT,
  shares bigint NOT NULL CHECK (shares > 0),
  cost_basis_cents bigint NOT NULL CHECK (cost_basis_cents BETWEEN 1 AND 9007199254740991),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (member_id, symbol)
);

CREATE TABLE public.simulated_trade_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id uuid NOT NULL REFERENCES public.members (id) ON DELETE RESTRICT,
  request_id uuid NOT NULL,
  symbol text NOT NULL REFERENCES public.simulated_market_assets (symbol) ON DELETE RESTRICT,
  side text NOT NULL CHECK (side IN ('buy', 'sell')),
  shares bigint NOT NULL CHECK (shares > 0),
  price_cents bigint NOT NULL CHECK (price_cents BETWEEN 1 AND 9007199254740991),
  gross_cents bigint NOT NULL CHECK (gross_cents BETWEEN 1 AND 9007199254740991),
  fee_cents bigint NOT NULL CHECK (fee_cents BETWEEN 0 AND 9007199254740991),
  ledger_entry_id uuid NOT NULL UNIQUE REFERENCES public.ledger_entries (id) ON DELETE RESTRICT,
  placed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (member_id, request_id)
);

CREATE INDEX simulated_trade_orders_member_time_idx
  ON public.simulated_trade_orders (member_id, placed_at DESC);

ALTER TABLE public.simulated_market_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.simulated_market_quotes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.member_positions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.simulated_trade_orders ENABLE ROW LEVEL SECURITY;

CREATE POLICY simulated_market_assets_read_authenticated
  ON public.simulated_market_assets FOR SELECT TO authenticated USING (true);
CREATE POLICY simulated_market_quotes_read_authenticated
  ON public.simulated_market_quotes FOR SELECT TO authenticated USING (true);
CREATE POLICY member_positions_select_owner
  ON public.member_positions FOR SELECT TO authenticated
  USING (member_id = (SELECT auth.uid()));
CREATE POLICY simulated_trade_orders_select_owner
  ON public.simulated_trade_orders FOR SELECT TO authenticated
  USING (member_id = (SELECT auth.uid()));

CREATE TRIGGER simulated_trade_orders_append_only
  BEFORE UPDATE OR DELETE ON public.simulated_trade_orders
  FOR EACH ROW EXECUTE FUNCTION public.reject_immutable_row();

REVOKE ALL ON TABLE public.simulated_market_assets,
  public.simulated_market_quotes, public.member_positions,
  public.simulated_trade_orders FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.simulated_market_assets,
  public.simulated_market_quotes, public.member_positions,
  public.simulated_trade_orders TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_trade(
  p_symbol text,
  p_side text,
  p_qty numeric,
  p_request_id uuid
)
RETURNS TABLE (
  trade_order_id uuid,
  entry_id uuid,
  wallet_balance_cents bigint,
  shares_held bigint
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_club_id uuid;
  v_fee_bps integer;
  v_wallet_account uuid;
  v_market_account uuid;
  v_fee_account uuid;
  v_symbol text;
  v_side text;
  v_qty bigint;
  v_price bigint;
  v_wallet_balance numeric;
  v_existing_shares bigint := 0;
  v_existing_basis bigint := 0;
  v_has_position boolean := false;
  v_gross numeric;
  v_fee bigint;
  v_total numeric;
  v_wallet_after numeric;
  v_new_shares bigint := 0;
  v_new_basis numeric;
  v_basis_removed bigint;
  v_entry_id uuid;
  v_order_id uuid;
  v_rows bigint;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '28000', MESSAGE = 'unauthenticated';
  END IF;
  IF p_request_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_request_id';
  END IF;
  IF p_qty IS NULL OR p_qty <> trunc(p_qty) OR p_qty <= 0 OR p_qty > 1000000 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_quantity';
  END IF;
  IF p_side IS NULL OR lower(btrim(p_side)) NOT IN ('buy', 'sell') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_side';
  END IF;
  v_symbol := upper(btrim(COALESCE(p_symbol, '')));
  IF v_symbol = '' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_symbol';
  END IF;
  v_side := lower(btrim(p_side));
  v_qty := p_qty::bigint;

  SELECT m.club_id, c.trade_fee_bps
    INTO v_club_id, v_fee_bps
  FROM public.members AS m
  JOIN public.clubs AS c ON c.id = m.club_id
  WHERE m.id = v_actor;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '28000', MESSAGE = 'no_membership';
  END IF;

  SELECT a.id INTO v_wallet_account
  FROM public.accounts AS a
  WHERE a.club_id = v_club_id AND a.member_id = v_actor AND a.kind = 'wallet';
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'wallet_not_provisioned';
  END IF;

  -- Serialize this member's trades on their wallet row. A retry with the same
  -- request ID observes the committed marker before rechecking price or funds.
  PERFORM a.id FROM public.accounts AS a
  WHERE a.id = v_wallet_account FOR UPDATE;
  IF EXISTS (
    SELECT 1 FROM public.processed_requests AS r
    WHERE r.member_id = v_actor AND r.request_id = p_request_id
    LIMIT 1
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'duplicate_request';
  END IF;

  SELECT q.price_cents INTO v_price
  FROM public.simulated_market_quotes AS q
  WHERE q.symbol = v_symbol
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'symbol_not_available';
  END IF;

  -- Internal clearing accounts are created only by this trusted RPC; no member
  -- or student account is created, and clients have no write grant on accounts.
  INSERT INTO public.accounts (club_id, member_id, kind, system_code)
  VALUES
    (v_club_id, NULL, 'system', 'simulated_market_clearing'),
    (v_club_id, NULL, 'system', 'simulated_market_fees')
  ON CONFLICT (club_id, system_code) WHERE kind = 'system' DO NOTHING;

  SELECT a.id INTO v_market_account FROM public.accounts AS a
  WHERE a.club_id = v_club_id AND a.kind = 'system'
    AND a.system_code = 'simulated_market_clearing';
  SELECT a.id INTO v_fee_account FROM public.accounts AS a
  WHERE a.club_id = v_club_id AND a.kind = 'system'
    AND a.system_code = 'simulated_market_fees';

  PERFORM a.id FROM public.accounts AS a
  WHERE a.id IN (v_wallet_account, v_market_account, v_fee_account)
  ORDER BY a.id FOR UPDATE;

  SELECT COALESCE(sum(l.delta_cents), 0) INTO v_wallet_balance
  FROM public.ledger_legs AS l WHERE l.account_id = v_wallet_account;

  SELECT p.shares, p.cost_basis_cents
    INTO v_existing_shares, v_existing_basis
  FROM public.member_positions AS p
  WHERE p.member_id = v_actor AND p.symbol = v_symbol
  FOR UPDATE;
  v_has_position := FOUND;
  IF NOT v_has_position THEN
    v_existing_shares := 0;
    v_existing_basis := 0;
  END IF;

  v_gross := v_price::numeric * v_qty::numeric;
  IF v_gross > 9007199254740991 THEN
    RAISE EXCEPTION USING ERRCODE = '22003', MESSAGE = 'trade_value_exceeds_safe_integer';
  END IF;
  v_fee := round(v_gross * v_fee_bps::numeric / 10000)::bigint;
  IF v_fee >= v_gross THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'fee_exceeds_proceeds';
  END IF;

  IF v_side = 'buy' THEN
    v_total := v_gross + v_fee;
    IF v_total > 9007199254740991 THEN
      RAISE EXCEPTION USING ERRCODE = '22003', MESSAGE = 'trade_value_exceeds_safe_integer';
    END IF;
    IF v_wallet_balance < v_total THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'insufficient_funds';
    END IF;
    IF v_existing_shares + v_qty > 9007199254740991 THEN
      RAISE EXCEPTION USING ERRCODE = '22003', MESSAGE = 'position_exceeds_safe_integer';
    END IF;
    v_new_shares := v_existing_shares + v_qty;
    v_new_basis := v_existing_basis::numeric + v_total;
    IF v_new_basis > 9007199254740991 THEN
      RAISE EXCEPTION USING ERRCODE = '22003', MESSAGE = 'position_cost_basis_exceeds_safe_integer';
    END IF;
    v_wallet_after := v_wallet_balance - v_total;
  ELSE
    IF NOT v_has_position OR v_existing_shares < v_qty THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'insufficient_shares';
    END IF;
    v_total := v_gross - v_fee;
    IF v_wallet_balance + v_total > 9007199254740991 THEN
      RAISE EXCEPTION USING ERRCODE = '22003', MESSAGE = 'wallet_balance_exceeds_safe_integer';
    END IF;
    v_new_shares := v_existing_shares - v_qty;
    v_basis_removed := CASE
      WHEN v_qty = v_existing_shares THEN v_existing_basis
      ELSE round(v_existing_basis::numeric * v_qty::numeric / v_existing_shares::numeric)::bigint
    END;
    v_new_basis := v_existing_basis - v_basis_removed;
    v_wallet_after := v_wallet_balance + v_total;
  END IF;

  INSERT INTO public.ledger_entries (club_id, kind, memo, created_by)
  VALUES (
    v_club_id,
    'trade',
    left(CASE WHEN v_side = 'buy' THEN 'Buy ' ELSE 'Sell ' END || v_qty::text || ' shares of ' || v_symbol, 240),
    v_actor
  )
  RETURNING id INTO v_entry_id;

  IF v_side = 'buy' THEN
    INSERT INTO public.ledger_legs (entry_id, club_id, account_id, delta_cents)
    VALUES
      (v_entry_id, v_club_id, v_wallet_account, -(v_total::bigint)),
      (v_entry_id, v_club_id, v_market_account, v_gross::bigint);
    IF v_fee > 0 THEN
      INSERT INTO public.ledger_legs (entry_id, club_id, account_id, delta_cents)
      VALUES (v_entry_id, v_club_id, v_fee_account, v_fee);
    END IF;

    INSERT INTO public.member_positions (member_id, symbol, shares, cost_basis_cents, updated_at)
    VALUES (v_actor, v_symbol, v_new_shares, v_new_basis::bigint, now())
    ON CONFLICT (member_id, symbol) DO UPDATE
      SET shares = EXCLUDED.shares,
          cost_basis_cents = EXCLUDED.cost_basis_cents,
          updated_at = EXCLUDED.updated_at;
  ELSE
    INSERT INTO public.ledger_legs (entry_id, club_id, account_id, delta_cents)
    VALUES
      (v_entry_id, v_club_id, v_wallet_account, v_total::bigint),
      (v_entry_id, v_club_id, v_market_account, -(v_gross::bigint));
    IF v_fee > 0 THEN
      INSERT INTO public.ledger_legs (entry_id, club_id, account_id, delta_cents)
      VALUES (v_entry_id, v_club_id, v_fee_account, v_fee);
    END IF;

    IF v_new_shares = 0 THEN
      DELETE FROM public.member_positions AS p
      WHERE p.member_id = v_actor AND p.symbol = v_symbol;
    ELSE
      UPDATE public.member_positions AS p
      SET shares = v_new_shares,
          cost_basis_cents = v_new_basis::bigint,
          updated_at = now()
      WHERE p.member_id = v_actor AND p.symbol = v_symbol;
    END IF;
  END IF;

  INSERT INTO public.simulated_trade_orders (
    member_id, request_id, symbol, side, shares, price_cents,
    gross_cents, fee_cents, ledger_entry_id
  ) VALUES (
    v_actor, p_request_id, v_symbol, v_side, v_qty, v_price,
    v_gross::bigint, v_fee, v_entry_id
  ) RETURNING id INTO v_order_id;

  INSERT INTO public.processed_requests (member_id, request_id, operation, entry_id)
  VALUES (v_actor, p_request_id, 'trade', v_entry_id)
  ON CONFLICT (member_id, request_id) DO NOTHING;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows = 0 THEN
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'duplicate_request';
  END IF;

  RETURN QUERY SELECT v_order_id, v_entry_id, v_wallet_after::bigint, v_new_shares;
END;
$function$;

REVOKE ALL ON FUNCTION public.rpc_trade(text, text, numeric, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_trade(text, text, numeric, uuid)
  TO authenticated;
