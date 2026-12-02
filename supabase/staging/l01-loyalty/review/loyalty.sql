-- Review candidate. Requires Reservation Core, PR05.3, PR05.4, Partner Publication and EMAIL-02.
BEGIN;
SET LOCAL search_path = pg_catalog;

DO $$
BEGIN
  IF current_user <> 'postgres'
     OR to_regprocedure('public.pickup_verification_v2(uuid)') IS NULL
     OR NOT EXISTS (SELECT FROM pg_proc
       WHERE oid=to_regprocedure('public.claim_reservation_confirmation_v1()')
         AND proowner=current_user::regrole AND prosecdef)
     OR NOT EXISTS (SELECT FROM pg_trigger
       WHERE tgrelid='cbt_reservation.reservations'::regclass
         AND tgname='require_active_reservation_store' AND tgenabled IN ('O','A'))
     OR (SELECT count(*) FROM pg_class
       WHERE oid IN ('cbt_reservation.reservations'::regclass,'cbt_admin_lite.reconciliation_history'::regclass,'cbt_pickup.reports'::regclass)
         AND relowner=current_user::regrole AND relrowsecurity AND relforcerowsecurity) <> 3 THEN
    RAISE EXCEPTION 'Verified Reservation Core, Partner Publication and PR05.4 owner required';
  END IF;
END;
$$;

-- Nullable evidence keeps the legacy pickup and reconciliation RPCs compatible.
ALTER TABLE cbt_pickup.reports ADD COLUMN fulfilled_quantity smallint CHECK (fulfilled_quantity BETWEEN 1 AND 3);
ALTER TABLE cbt_admin_lite.reconciliation_history ADD COLUMN fulfilled_quantity smallint
  CHECK (fulfilled_quantity IS NULL OR (kind='pickup' AND state='confirmed' AND fulfilled_quantity BETWEEN 0 AND 3));

CREATE ROLE cbt_loyalty_engine NOLOGIN NOINHERIT NOBYPASSRLS;
CREATE SCHEMA cbt_loyalty;
REVOKE ALL ON SCHEMA cbt_loyalty FROM PUBLIC, anon, authenticated, authenticator, service_role;
GRANT USAGE ON SCHEMA cbt_loyalty, cbt_reservation, cbt_admin_lite, cbt_pickup TO cbt_loyalty_engine;

CREATE TABLE cbt_loyalty.campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  starts_at timestamptz NOT NULL CHECK (isfinite(starts_at)),
  enabled boolean NOT NULL DEFAULT false,
  ends_at timestamptz CHECK (isfinite(ends_at) AND ends_at>starts_at),
  suspended boolean NOT NULL DEFAULT false,
  redemption_ready boolean NOT NULL DEFAULT false
);
CREATE UNIQUE INDEX loyalty_one_enabled_campaign ON cbt_loyalty.campaigns (enabled) WHERE enabled;

CREATE TABLE cbt_loyalty.cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES cbt_loyalty.campaigns(id) ON DELETE RESTRICT,
  customer_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  cycle integer NOT NULL DEFAULT 1 CHECK (cycle > 0),
  stamps smallint NOT NULL DEFAULT 0 CHECK (stamps BETWEEN 0 AND 3),
  closed boolean NOT NULL DEFAULT false CHECK (NOT closed OR stamps = 3),
  opened_at timestamptz,
  revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (campaign_id,customer_id,cycle)
);
CREATE UNIQUE INDEX loyalty_one_current_card ON cbt_loyalty.cards(campaign_id,customer_id) WHERE NOT closed;

-- A card's primary key is its only reward identity. A hold is derived from its open redemption.
CREATE TABLE cbt_loyalty.rewards (
  card_id uuid PRIMARY KEY REFERENCES cbt_loyalty.cards(id) ON DELETE RESTRICT,
  issued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  disputed boolean NOT NULL DEFAULT false,
  redeemed_at timestamptz CHECK (redeemed_at >= issued_at)
);

-- Verified ordinary-sale terms only. Multiple price bands need explicit approved rows.
-- The latest version for a store/price is chosen before checking its expiry.
CREATE TABLE cbt_loyalty.ordinary_settlement_terms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE RESTRICT,
  ordinary_unit_price_vnd integer NOT NULL CHECK (ordinary_unit_price_vnd>0),
  partner_amount_vnd integer NOT NULL CHECK (partner_amount_vnd>=0),
  agreement_ref text NOT NULL CHECK (char_length(btrim(agreement_ref)) BETWEEN 1 AND 240),
  settlement_basis text NOT NULL CHECK (char_length(btrim(settlement_basis)) BETWEEN 1 AND 240),
  verified_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  verified_at timestamptz NOT NULL CHECK (isfinite(verified_at)),
  effective_from timestamptz NOT NULL CHECK (isfinite(effective_from)),
  effective_until timestamptz CHECK (isfinite(effective_until) AND effective_until>effective_from),
  UNIQUE (store_id,ordinary_unit_price_vnd,effective_from)
);

CREATE TABLE cbt_loyalty.redemptions (
  reservation_id uuid PRIMARY KEY REFERENCES cbt_reservation.reservations(id) ON DELETE RESTRICT,
  card_id uuid NOT NULL REFERENCES cbt_loyalty.rewards(card_id) ON DELETE RESTRICT,
  listed_price_vnd integer NOT NULL CHECK (listed_price_vnd BETWEEN 1 AND 39000),
  reward_discount_vnd integer GENERATED ALWAYS AS (listed_price_vnd) STORED,
  customer_payable_vnd integer GENERATED ALWAYS AS (0) STORED,
  funding_source text NOT NULL DEFAULT 'VNVH' CHECK (funding_source='VNVH'),
  settlement_term_id uuid NOT NULL REFERENCES cbt_loyalty.ordinary_settlement_terms(id) ON DELETE RESTRICT,
  agreement_ref text NOT NULL,
  settlement_basis text NOT NULL,
  partner_settlement_vnd integer NOT NULL CHECK (partner_settlement_vnd>=0),
  released_reason text CHECK (released_reason IN ('cancelled','no_show')),
  released_note text CHECK (char_length(released_note) BETWEEN 1 AND 240),
  released_pickup_revision integer CHECK (released_pickup_revision>=0),
  released_by uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  released_at timestamptz,
  CHECK ((released_at IS NULL)=(released_reason IS NULL)),
  CHECK ((released_reason IS NOT DISTINCT FROM 'no_show')=(released_by IS NOT NULL AND released_note IS NOT NULL AND released_pickup_revision IS NOT NULL))
);
CREATE UNIQUE INDEX loyalty_one_open_redemption ON cbt_loyalty.redemptions(card_id) WHERE released_at IS NULL;

CREATE TABLE cbt_loyalty.settlement_obligations (
  reservation_id uuid PRIMARY KEY REFERENCES cbt_loyalty.redemptions(reservation_id) ON DELETE RESTRICT,
  pickup_revision integer NOT NULL CHECK (pickup_revision>0),
  payment_revision integer NOT NULL CHECK (payment_revision>0),
  partner_settlement_vnd integer NOT NULL CHECK (partner_settlement_vnd>=0),
  vnvh_funding_obligation_vnd integer GENERATED ALWAYS AS (partner_settlement_vnd) STORED,
  recognized_at timestamptz NOT NULL
);

CREATE TABLE cbt_loyalty.reward_review_history (
  card_id uuid NOT NULL REFERENCES cbt_loyalty.rewards(card_id) ON DELETE RESTRICT,
  idempotency_key uuid NOT NULL,
  expected_card_revision integer NOT NULL CHECK (expected_card_revision>=0),
  revision integer GENERATED ALWAYS AS (expected_card_revision+1) STORED,
  actor_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  action text NOT NULL CHECK (action IN ('keep_dispute','clear_dispute')),
  reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 1 AND 240),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (card_id,idempotency_key),
  UNIQUE (card_id,revision)
);

CREATE TABLE cbt_loyalty.ledger (
  campaign_id uuid NOT NULL REFERENCES cbt_loyalty.campaigns(id) ON DELETE RESTRICT,
  reservation_id uuid NOT NULL REFERENCES cbt_reservation.reservations(id) ON DELETE RESTRICT,
  card_id uuid REFERENCES cbt_loyalty.cards(id) ON DELETE RESTRICT,
  pickup_revision integer NOT NULL CHECK (pickup_revision >= 0),
  payment_revision integer NOT NULL CHECK (payment_revision >= 0),
  outcome text NOT NULL CHECK (outcome IN ('pending','earned','revoked','skipped','review_required')),
  stamps smallint NOT NULL CHECK (stamps BETWEEN 0 AND 3),
  reason text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (campaign_id,reservation_id,pickup_revision,payment_revision,outcome),
  CHECK ((outcome IN ('earned','pending')) = (stamps > 0)),
  CHECK (outcome NOT IN ('earned','pending','revoked') OR card_id IS NOT NULL),
  CHECK (outcome <> 'pending' OR (pickup_revision=0 AND payment_revision=0)),
  CHECK (outcome IN ('pending','skipped') OR pickup_revision>0 OR payment_revision>0),
  CHECK (outcome <> 'earned' OR (pickup_revision > 0 AND payment_revision > 0))
);
CREATE UNIQUE INDEX loyalty_one_earn_per_reservation ON cbt_loyalty.ledger(reservation_id) WHERE outcome = 'earned';
CREATE UNIQUE INDEX loyalty_one_pending_source ON cbt_loyalty.ledger(reservation_id) WHERE outcome='pending';
CREATE INDEX loyalty_card_events ON cbt_loyalty.ledger(card_id,outcome,reservation_id);

DO $$
DECLARE relation regclass;
BEGIN
  FOREACH relation IN ARRAY ARRAY[
    'cbt_loyalty.campaigns'::regclass,'cbt_loyalty.cards'::regclass,'cbt_loyalty.rewards'::regclass,
    'cbt_loyalty.redemptions'::regclass,'cbt_loyalty.ledger'::regclass,
    'cbt_loyalty.ordinary_settlement_terms'::regclass,'cbt_loyalty.settlement_obligations'::regclass,
    'cbt_loyalty.reward_review_history'::regclass
  ] LOOP
    EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY',relation);
    EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY',relation);
    EXECUTE format('REVOKE ALL ON TABLE %s FROM PUBLIC, anon, authenticated, authenticator, service_role',relation);
    EXECUTE format('CREATE POLICY loyalty_engine_access ON %s TO cbt_loyalty_engine USING (true) WITH CHECK (true)',relation);
  END LOOP;
END;
$$;
GRANT SELECT ON ALL TABLES IN SCHEMA cbt_loyalty TO cbt_loyalty_engine;
GRANT INSERT ON cbt_loyalty.cards,cbt_loyalty.rewards,cbt_loyalty.redemptions,cbt_loyalty.ledger,
  cbt_loyalty.settlement_obligations,cbt_loyalty.reward_review_history TO cbt_loyalty_engine;
GRANT UPDATE (stamps,closed,revision,updated_at) ON cbt_loyalty.cards TO cbt_loyalty_engine;
GRANT UPDATE (redeemed_at,disputed) ON cbt_loyalty.rewards TO cbt_loyalty_engine;
GRANT UPDATE (released_at,released_reason,released_by,released_note,released_pickup_revision) ON cbt_loyalty.redemptions TO cbt_loyalty_engine;
GRANT SELECT (id,customer_id,created_at,cancelled_at,quantity,total_price_vnd,pickup_ends_at,pickup_day)
  ON cbt_reservation.reservations TO cbt_loyalty_engine;
GRANT SELECT (reservation_id,kind,revision,state,collected_amount_vnd,recorded_at,fulfilled_quantity)
  ON cbt_admin_lite.reconciliation_history TO cbt_loyalty_engine;
GRANT SELECT (reservation_id) ON cbt_pickup.reports TO cbt_loyalty_engine;
CREATE POLICY loyalty_engine_report_read ON cbt_pickup.reports FOR SELECT TO cbt_loyalty_engine USING (true);
CREATE POLICY loyalty_engine_ticket_read ON cbt_reservation.reservations FOR SELECT TO cbt_loyalty_engine USING (true);
CREATE POLICY loyalty_engine_history_read ON cbt_admin_lite.reconciliation_history FOR SELECT TO cbt_loyalty_engine USING (true);

GRANT cbt_authz_reader TO CURRENT_USER WITH SET TRUE, INHERIT FALSE GRANTED BY CURRENT_USER;
SET LOCAL ROLE cbt_authz_reader;
GRANT EXECUTE ON FUNCTION cbt_reservation.admin_subject() TO cbt_loyalty_engine;
RESET ROLE;
REVOKE cbt_authz_reader FROM CURRENT_USER GRANTED BY CURRENT_USER;

GRANT cbt_customer_profile TO CURRENT_USER WITH SET TRUE, INHERIT FALSE GRANTED BY CURRENT_USER;
SET LOCAL ROLE cbt_customer_profile;
GRANT EXECUTE ON FUNCTION cbt_reservation.customer_subject() TO cbt_loyalty_engine;
RESET ROLE;
REVOKE cbt_customer_profile FROM CURRENT_USER GRANTED BY CURRENT_USER;
GRANT cbt_reservation_api TO CURRENT_USER WITH SET TRUE, INHERIT FALSE GRANTED BY CURRENT_USER;
SET LOCAL ROLE cbt_reservation_api;
GRANT EXECUTE ON FUNCTION public.create_reservation_v1(uuid,integer,uuid) TO cbt_loyalty_engine;
RESET ROLE;
REVOKE cbt_reservation_api FROM CURRENT_USER GRANTED BY CURRENT_USER;

CREATE FUNCTION cbt_loyalty.lock_account(p_customer uuid) RETURNS void
LANGUAGE sql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
  SELECT pg_advisory_xact_lock(hashtextextended(p_customer::text, 60102));
$$;

CREATE FUNCTION public.report_store_pickup_quantity_v1(
  p_reservation_id uuid, p_store_id uuid, p_pin_version uuid, p_expires_at timestamptz, p_idempotency_key uuid, p_fulfilled_quantity integer
)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp SET row_security = on
AS $$
DECLARE
  pin cbt_pickup.store_pins;
  ticket record;
  checked_at timestamptz;
  reported timestamptz;
BEGIN
  IF current_setting('transaction_isolation') <> 'read committed'
  THEN RAISE EXCEPTION USING ERRCODE = '0A000', MESSAGE = 'READ_COMMITTED_REQUIRED'; END IF;
  IF p_expires_at IS NULL OR NOT isfinite(p_expires_at) OR p_idempotency_key IS NULL
  THEN RETURN '{"status":"invalid"}'::jsonb; END IF;

  PERFORM pg_advisory_xact_lock_shared(hashtextextended(p_store_id::text, 53002));
  SELECT * INTO pin FROM cbt_pickup.store_pins WHERE store_id = p_store_id;
  IF NOT FOUND OR pin.version IS DISTINCT FROM p_pin_version OR pin.revoked_at IS NOT NULL
  THEN RETURN '{"status":"invalid"}'::jsonb; END IF;
  -- Same ticket lock as the cancellation RPC, before the eligibility snapshot.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_reservation_id::text, 53001));
  SELECT store_id, pickup_starts_at, pickup_ends_at, cancelled_at, quantity
  INTO ticket FROM cbt_reservation.reservations WHERE id = p_reservation_id;
  IF NOT FOUND THEN RETURN '{"status":"invalid"}'::jsonb; END IF;

  IF p_fulfilled_quantity IS NULL OR p_fulfilled_quantity NOT BETWEEN 1 AND ticket.quantity
  THEN RETURN '{"status":"invalid"}'::jsonb; END IF;
  checked_at := clock_timestamp();
  IF ticket.store_id IS DISTINCT FROM p_store_id OR ticket.cancelled_at IS NOT NULL
    OR checked_at < ticket.pickup_starts_at
    OR checked_at >= LEAST(pin.expires_at, p_expires_at, ticket.pickup_ends_at + interval '30 minutes')
    OR p_expires_at > checked_at + interval '5 minutes'
  THEN RETURN '{"status":"invalid"}'::jsonb; END IF;

  INSERT INTO cbt_pickup.reports (reservation_id, store_id, pin_version, reported_at, idempotency_key, fulfilled_quantity)
  VALUES (p_reservation_id, p_store_id, p_pin_version, checked_at, p_idempotency_key, p_fulfilled_quantity)
  ON CONFLICT (reservation_id) DO NOTHING RETURNING reported_at INTO reported;
  IF FOUND THEN RETURN jsonb_build_object('status', 'reported', 'reportedAt', reported); END IF;
  SELECT reported_at INTO reported FROM cbt_pickup.reports WHERE reservation_id = p_reservation_id
    AND fulfilled_quantity IS NOT DISTINCT FROM p_fulfilled_quantity;
  IF NOT FOUND THEN RETURN '{"status":"quantity_conflict"}'::jsonb; END IF;
  RETURN jsonb_build_object('status', 'already_reported', 'reportedAt', reported);
END;
$$;

CREATE FUNCTION public.admin_reconcile_quantity_v1(p_id uuid,p_kind text,p_state text,p_amount integer,p_evidence text,
  p_reason text,p_expected_revision integer,p_key uuid,p_fulfilled_quantity integer)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp SET row_security = on
AS $$
DECLARE
  actor uuid := cbt_reservation.admin_subject();
  ticket record;
  prior cbt_admin_lite.reconciliation_history;
  event cbt_admin_lite.reconciliation_history;
  reason_text text := btrim(p_reason);
  was_replay boolean;
  checked_at timestamptz;
BEGIN
  IF actor IS NULL THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='ADMIN_REQUIRED'; END IF;
  IF current_setting('transaction_isolation') <> 'read committed'
  THEN RAISE EXCEPTION USING ERRCODE='0A000',MESSAGE='READ_COMMITTED_REQUIRED'; END IF;
  IF p_id IS NULL OR p_kind IS NULL OR p_kind NOT IN ('pickup','payment') OR p_key IS NULL
     OR p_state IS NULL OR p_expected_revision IS NULL OR p_expected_revision NOT BETWEEN 0 AND 2147483646
     OR coalesce(char_length(reason_text),0) NOT BETWEEN 1 AND 240
     OR p_evidence IS NULL OR p_evidence NOT IN ('report','manual')
     OR (p_kind='pickup' AND (p_state NOT IN ('pending','confirmed') OR p_amount IS NOT NULL))
     OR (p_kind='payment' AND (p_state NOT IN ('pending','reconciled')
         OR (p_state='reconciled' AND (p_amount IS NULL OR p_amount < 0))
         OR (p_state='pending' AND p_amount IS NOT NULL)))
  THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='INVALID_RECONCILIATION'; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_id::text,53001));
  SELECT cancelled_at,pickup_starts_at,total_price_vnd,quantity INTO ticket
    FROM cbt_reservation.reservations WHERE id=p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'RESERVATION_NOT_FOUND'; END IF;
  IF p_kind IS DISTINCT FROM 'pickup' OR p_state IS DISTINCT FROM 'confirmed'
     OR p_fulfilled_quantity IS NULL OR p_fulfilled_quantity NOT BETWEEN 0 AND ticket.quantity
  THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='INVALID_FULFILLED_QUANTITY'; END IF;
  SELECT * INTO event FROM cbt_admin_lite.reconciliation_history
    WHERE reservation_id=p_id AND kind=p_kind AND idempotency_key=p_key;
  was_replay := FOUND;
  IF was_replay THEN
    IF (event.actor_id,event.state,event.collected_amount_vnd,event.evidence,event.reason,event.revision-1,event.fulfilled_quantity)
         IS DISTINCT FROM (actor,p_state,p_amount,p_evidence,reason_text,p_expected_revision,p_fulfilled_quantity)
    THEN RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT'; END IF;
  ELSE
    checked_at := clock_timestamp();
    IF ticket.cancelled_at IS NOT NULL OR checked_at < ticket.pickup_starts_at
    THEN RAISE EXCEPTION 'RECONCILIATION_UNAVAILABLE'; END IF;
    IF p_evidence='report' AND NOT EXISTS (SELECT FROM cbt_pickup.reports WHERE reservation_id=p_id)
    THEN RAISE EXCEPTION 'PICKUP_REPORT_REQUIRED'; END IF;
    SELECT * INTO prior FROM cbt_admin_lite.reconciliation_history
      WHERE reservation_id=p_id AND kind=p_kind ORDER BY revision DESC LIMIT 1;
    IF coalesce(prior.revision,0) <> p_expected_revision THEN RAISE EXCEPTION 'RECONCILIATION_CONFLICT'; END IF;
    IF (coalesce(prior.state,'pending'),prior.collected_amount_vnd,prior.fulfilled_quantity) IS NOT DISTINCT FROM (p_state,p_amount,p_fulfilled_quantity)
    THEN RAISE EXCEPTION 'RECONCILIATION_UNCHANGED'; END IF;
    INSERT INTO cbt_admin_lite.reconciliation_history
      (reservation_id,kind,revision,idempotency_key,actor_id,recorded_at,reason,evidence,state,collected_amount_vnd,
       committed_amount_vnd,previous_state,previous_collected_amount_vnd,fulfilled_quantity)
    VALUES (p_id,p_kind,p_expected_revision+1,p_key,actor,checked_at,reason_text,p_evidence,p_state,p_amount,
       ticket.total_price_vnd,coalesce(prior.state,'pending'),prior.collected_amount_vnd,p_fulfilled_quantity)
    RETURNING * INTO event;
  END IF;
  RETURN jsonb_build_object('kind',event.kind,'state',event.state,'revision',event.revision,'replayed',was_replay,
    'recordedAt',event.recorded_at,'committedAmountVnd',event.committed_amount_vnd,'collectedAmountVnd',event.collected_amount_vnd);
END;
$$;

-- Report evidence and official reconciliation each enter from an authoritative INSERT.
CREATE FUNCTION cbt_loyalty.ordinary_term_id(p_store uuid,p_price integer,p_booked_at timestamptz)
RETURNS uuid
LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT selected.id FROM (
    SELECT t.* FROM cbt_loyalty.ordinary_settlement_terms t
    WHERE store_id=p_store AND ordinary_unit_price_vnd=p_price AND effective_from<=p_booked_at
    ORDER BY effective_from DESC LIMIT 1
  ) selected WHERE selected.verified_at<=p_booked_at
    AND (selected.effective_until IS NULL OR selected.effective_until>p_booked_at)
$$;

CREATE FUNCTION cbt_loyalty.has_reward_settlement(p_at timestamptz) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT EXISTS (SELECT FROM public.catalog_reservation_bags_v1 b
    JOIN public.catalog_stores s ON s.id=b.store_id
    WHERE b.rescue_price BETWEEN 1 AND 39000 AND
      cbt_loyalty.ordinary_term_id(b.store_id,b.rescue_price,p_at) IS NOT NULL)
$$;

CREATE FUNCTION cbt_loyalty.observe_report() RETURNS trigger
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET row_security = on AS $$
DECLARE
  ticket record;
  campaign cbt_loyalty.campaigns;
  card cbt_loyalty.cards;
BEGIN
  IF NEW.fulfilled_quantity IS NULL THEN RETURN NEW; END IF;
  SELECT id,customer_id,created_at,cancelled_at,quantity,total_price_vnd INTO STRICT ticket
    FROM cbt_reservation.reservations WHERE id=NEW.reservation_id;
  IF ticket.cancelled_at IS NOT NULL OR ticket.total_price_vnd<=0
     OR NEW.fulfilled_quantity<>ticket.quantity THEN RETURN NEW; END IF;
  PERFORM cbt_loyalty.lock_account(ticket.customer_id);
  SELECT * INTO campaign FROM cbt_loyalty.campaigns
    WHERE enabled AND redemption_ready AND NOT suspended AND starts_at<=ticket.created_at
      AND cbt_loyalty.has_reward_settlement(NEW.reported_at)
      AND starts_at<=NEW.reported_at AND (ends_at IS NULL OR ends_at>NEW.reported_at);
  IF NOT FOUND OR EXISTS (SELECT FROM cbt_loyalty.redemptions WHERE reservation_id=ticket.id)
    OR EXISTS (SELECT FROM cbt_loyalty.ledger WHERE reservation_id=ticket.id
               AND outcome IN ('earned','revoked','skipped'))
    OR EXISTS (SELECT FROM cbt_admin_lite.reconciliation_history
        WHERE reservation_id=ticket.id AND
          ((kind='pickup' AND fulfilled_quantity<ticket.quantity)
           OR (kind='payment' AND state='reconciled' AND collected_amount_vnd<>ticket.total_price_vnd)))
    THEN RETURN NEW; END IF;
  SELECT * INTO card FROM cbt_loyalty.cards
    WHERE campaign_id=campaign.id AND customer_id=ticket.customer_id AND NOT closed;
  IF card.stamps=3 OR ticket.created_at<card.opened_at OR EXISTS (SELECT FROM cbt_loyalty.rewards r JOIN cbt_loyalty.cards c ON c.id=r.card_id
       WHERE c.customer_id=ticket.customer_id AND c.campaign_id<>campaign.id AND r.redeemed_at IS NULL) THEN
    -- Report-only terminal evidence. It must not reappear after rollover.
    INSERT INTO cbt_loyalty.ledger(campaign_id,reservation_id,card_id,pickup_revision,payment_revision,outcome,stamps,reason)
      VALUES (campaign.id,ticket.id,card.id,0,0,'skipped',0,'earning_locked_at_report');
    RETURN NEW;
  END IF;
  IF card.id IS NULL THEN
    INSERT INTO cbt_loyalty.cards(campaign_id,customer_id) VALUES (campaign.id,ticket.customer_id) RETURNING * INTO card;
  END IF;
  INSERT INTO cbt_loyalty.ledger(campaign_id,reservation_id,card_id,pickup_revision,payment_revision,outcome,stamps,reason)
    VALUES (campaign.id,ticket.id,card.id,0,0,'pending',NEW.fulfilled_quantity,'authorized_store_report');
  UPDATE cbt_loyalty.cards SET revision=revision+1,updated_at=clock_timestamp() WHERE id=card.id;
  RETURN NEW;
END;
$$;

CREATE FUNCTION cbt_loyalty.observe_reconciliation() RETURNS trigger
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET row_security = on AS $$
DECLARE
  ticket record;
  campaign cbt_loyalty.campaigns;
  card cbt_loyalty.cards;
  hold cbt_loyalty.redemptions;
  source cbt_loyalty.ledger;
  pickup record;
  payment record;
  credited integer := 0;
  decision text;
  decision_reason text;
  reward_received_at timestamptz;
BEGIN
  SELECT id,customer_id,created_at,cancelled_at,quantity,total_price_vnd INTO STRICT ticket
    FROM cbt_reservation.reservations WHERE id=NEW.reservation_id;
  PERFORM cbt_loyalty.lock_account(ticket.customer_id);
  SELECT * INTO hold FROM cbt_loyalty.redemptions WHERE reservation_id=ticket.id;
  SELECT * INTO source FROM cbt_loyalty.ledger WHERE reservation_id=ticket.id
    AND outcome IN ('earned','pending','skipped','revoked')
    ORDER BY CASE outcome WHEN 'earned' THEN 1 WHEN 'revoked' THEN 2 WHEN 'skipped' THEN 3 ELSE 4 END LIMIT 1;
  SELECT revision,state,recorded_at,fulfilled_quantity INTO pickup FROM cbt_admin_lite.reconciliation_history
    WHERE reservation_id=ticket.id AND kind='pickup' ORDER BY revision DESC LIMIT 1;
  SELECT revision,state,recorded_at,collected_amount_vnd INTO payment FROM cbt_admin_lite.reconciliation_history
    WHERE reservation_id=ticket.id AND kind='payment' ORDER BY revision DESC LIMIT 1;

  IF hold.reservation_id IS NOT NULL THEN
    SELECT * INTO STRICT card FROM cbt_loyalty.cards WHERE id=hold.card_id;
    IF (hold.released_at IS NOT NULL AND pickup.state='confirmed' AND coalesce(pickup.fulfilled_quantity,1)>0)
       OR (payment.state='reconciled' AND payment.collected_amount_vnd<>0)
       OR (pickup.state='confirmed' AND pickup.fulfilled_quantity=0 AND
           (card.closed OR EXISTS (SELECT FROM cbt_pickup.reports WHERE reservation_id=ticket.id)))
       OR (card.closed AND (pickup.state='pending' OR payment.state='pending')) THEN
      decision := 'review_required'; decision_reason := 'reward_evidence_conflict';
    ELSIF hold.released_at IS NULL AND pickup.state='confirmed' AND coalesce(pickup.fulfilled_quantity,1)=1
      AND payment.state='reconciled' AND payment.collected_amount_vnd=0 AND ticket.cancelled_at IS NULL THEN
      UPDATE cbt_loyalty.rewards SET redeemed_at=clock_timestamp()
        WHERE card_id=card.id AND redeemed_at IS NULL RETURNING redeemed_at INTO reward_received_at;
      IF FOUND THEN
        INSERT INTO cbt_loyalty.settlement_obligations(reservation_id,pickup_revision,payment_revision,
          partner_settlement_vnd,recognized_at)
        VALUES (ticket.id,pickup.revision,payment.revision,hold.partner_settlement_vnd,reward_received_at);
        UPDATE cbt_loyalty.cards SET closed=true,revision=revision+1,updated_at=clock_timestamp() WHERE id=card.id;
        INSERT INTO cbt_loyalty.cards(campaign_id,customer_id,cycle,opened_at)
          VALUES (card.campaign_id,card.customer_id,card.cycle+1,reward_received_at);
      END IF;
    END IF;
    IF decision IS NULL THEN RETURN NEW; END IF;
    SELECT * INTO STRICT campaign FROM cbt_loyalty.campaigns WHERE id=card.campaign_id;
  ELSE
    IF source.outcome IN ('skipped','revoked') THEN RETURN NEW; END IF;
    SELECT * INTO campaign FROM cbt_loyalty.campaigns
      WHERE id=source.campaign_id OR (source.campaign_id IS NULL AND enabled AND redemption_ready
        AND NOT suspended AND cbt_loyalty.has_reward_settlement(NEW.recorded_at)
        AND starts_at<=NEW.recorded_at AND (ends_at IS NULL OR ends_at>NEW.recorded_at));
    IF NOT FOUND THEN RETURN NEW; END IF;
    SELECT * INTO card FROM cbt_loyalty.cards
      WHERE campaign_id=campaign.id AND customer_id=ticket.customer_id AND NOT closed;

    IF source.outcome='earned' THEN
      SELECT * INTO STRICT card FROM cbt_loyalty.cards WHERE id=source.card_id;
      decision := 'review_required'; decision_reason := 'post_award_revision';
    ELSIF pickup.state='confirmed' AND pickup.fulfilled_quantity<ticket.quantity
      OR payment.state='reconciled' AND payment.collected_amount_vnd<>ticket.total_price_vnd THEN
      decision := CASE WHEN source.outcome='pending' THEN 'revoked' ELSE 'review_required' END;
      decision_reason := CASE WHEN pickup.fulfilled_quantity<ticket.quantity
        THEN 'partial_fulfillment' ELSE 'collection_mismatch' END;
      IF source.outcome='pending' THEN SELECT * INTO STRICT card FROM cbt_loyalty.cards WHERE id=source.card_id; END IF;
    ELSIF pickup.state IS DISTINCT FROM 'confirmed' OR payment.state IS DISTINCT FROM 'reconciled' THEN
      RETURN NEW;
    ELSIF ticket.cancelled_at IS NOT NULL OR ticket.total_price_vnd<=0 THEN
      RETURN NEW;
    ELSIF ticket.created_at<campaign.starts_at
      OR greatest(pickup.recorded_at,payment.recorded_at)<campaign.starts_at THEN
      decision := 'skipped'; decision_reason := 'activation_boundary';
    ELSIF NOT campaign.enabled OR NOT campaign.redemption_ready OR campaign.suspended
      OR NOT cbt_loyalty.has_reward_settlement(NEW.recorded_at) OR (campaign.ends_at IS NOT NULL
      AND greatest(pickup.recorded_at,payment.recorded_at)>=campaign.ends_at) THEN
      decision := 'skipped'; decision_reason := 'earning_closed';
    ELSIF card.stamps=3 OR ticket.created_at<card.opened_at OR EXISTS (SELECT FROM cbt_loyalty.rewards r JOIN cbt_loyalty.cards c ON c.id=r.card_id
       WHERE c.customer_id=ticket.customer_id AND c.campaign_id<>campaign.id AND r.redeemed_at IS NULL)
      OR (source.card_id IS NOT NULL AND source.card_id IS DISTINCT FROM card.id) THEN
      decision := 'skipped'; decision_reason := 'earning_locked_or_prior_cycle';
    ELSIF ticket.quantity>1 AND pickup.fulfilled_quantity IS NULL THEN
      decision := 'review_required'; decision_reason := 'collected_quantity_unverified';
    ELSIF EXISTS (SELECT FROM cbt_loyalty.ledger WHERE reservation_id=ticket.id
                  AND reason IN ('partial_fulfillment','collection_mismatch')) THEN
      decision := 'review_required'; decision_reason := 'prior_partial_evidence';
    ELSE
      IF card.id IS NULL THEN
        INSERT INTO cbt_loyalty.cards(campaign_id,customer_id) VALUES (campaign.id,ticket.customer_id) RETURNING * INTO card;
      END IF;
      decision := 'earned'; decision_reason := 'paid_and_collected';
      credited := least(ticket.quantity,3-card.stamps);
    END IF;
  END IF;

  INSERT INTO cbt_loyalty.ledger(campaign_id,reservation_id,card_id,pickup_revision,payment_revision,outcome,stamps,reason)
    VALUES (campaign.id,ticket.id,card.id,coalesce(pickup.revision,0),coalesce(payment.revision,0),decision,credited,decision_reason);
  IF decision='revoked' THEN
    INSERT INTO cbt_loyalty.ledger(campaign_id,reservation_id,card_id,pickup_revision,payment_revision,outcome,stamps,reason)
      VALUES (campaign.id,ticket.id,card.id,coalesce(pickup.revision,0),coalesce(payment.revision,0),
              'review_required',0,decision_reason);
  END IF;
  IF decision='review_required' AND decision_reason IN ('post_award_revision','reward_evidence_conflict') THEN
    UPDATE cbt_loyalty.rewards SET disputed=true WHERE card_id=card.id AND NOT disputed;
  END IF;
  IF card.id IS NOT NULL THEN
    UPDATE cbt_loyalty.cards SET stamps=stamps+credited,revision=revision+1,updated_at=clock_timestamp()
      WHERE id=card.id RETURNING * INTO card;
    IF credited>0 AND card.stamps=3 THEN
      INSERT INTO cbt_loyalty.rewards(card_id,disputed) VALUES (card.id,EXISTS (
        SELECT FROM cbt_loyalty.ledger l WHERE l.card_id=card.id AND l.reason='post_award_revision'));
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE FUNCTION cbt_loyalty.release_cancelled_reward() RETURNS trigger
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET row_security = on AS $$
BEGIN
  PERFORM cbt_loyalty.lock_account(NEW.customer_id);
  UPDATE cbt_loyalty.redemptions d SET released_at=NEW.cancelled_at,released_reason='cancelled'
    WHERE d.reservation_id=NEW.id AND d.released_at IS NULL
      AND EXISTS (SELECT FROM cbt_loyalty.rewards r WHERE r.card_id=d.card_id AND r.redeemed_at IS NULL);
  IF FOUND THEN
    UPDATE cbt_loyalty.cards c SET revision=revision+1,updated_at=clock_timestamp()
      FROM cbt_loyalty.redemptions d WHERE d.reservation_id=NEW.id AND c.id=d.card_id;
  END IF;
  RETURN NEW;
END;
$$;

-- Reward reservation uses the existing reservation transaction, with a contractual snapshot.
CREATE FUNCTION cbt_loyalty.hold_reward(p_card uuid,p_bag uuid,p_key uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET row_security = on AS $$
DECLARE
  subject_id uuid := cbt_reservation.customer_subject();
  receipt jsonb;
  ticket_id uuid;
  price integer;
  term cbt_loyalty.ordinary_settlement_terms;
  card cbt_loyalty.cards;
  campaign cbt_loyalty.campaigns;
BEGIN
  IF subject_id IS NULL THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='CUSTOMER_REQUIRED'; END IF;
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION USING ERRCODE='0A000',MESSAGE='READ_COMMITTED_REQUIRED';
  END IF;
  SELECT * INTO card FROM cbt_loyalty.cards WHERE id=p_card AND customer_id=subject_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'REWARD_UNAVAILABLE'; END IF;
  SELECT * INTO STRICT campaign FROM cbt_loyalty.campaigns WHERE id=card.campaign_id;
  IF campaign.suspended OR NOT campaign.redemption_ready OR campaign.starts_at>clock_timestamp()
    THEN RAISE EXCEPTION 'REDEMPTION_DISABLED'; END IF;
  -- This obtains the existing customer and bag locks first. Failure below rolls back the whole booking.
  receipt := public.create_reservation_v1(p_bag,1,p_key);
  ticket_id := (receipt #>> '{reservation,id}')::uuid;
  PERFORM cbt_loyalty.lock_account(subject_id);
  IF (receipt->>'replayed')::boolean THEN
    IF NOT EXISTS (SELECT FROM cbt_loyalty.redemptions WHERE reservation_id=ticket_id AND card_id=p_card)
      THEN RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT'; END IF;
    RETURN receipt;
  END IF;
  SELECT * INTO STRICT campaign FROM cbt_loyalty.campaigns WHERE id=card.campaign_id;
  IF campaign.suspended OR NOT campaign.redemption_ready OR campaign.starts_at>clock_timestamp()
    THEN RAISE EXCEPTION 'REDEMPTION_DISABLED'; END IF;
  IF NOT EXISTS (SELECT FROM cbt_loyalty.rewards WHERE card_id=p_card AND redeemed_at IS NULL AND NOT disputed)
    OR EXISTS (SELECT FROM cbt_loyalty.redemptions WHERE card_id=p_card AND released_at IS NULL)
    THEN RAISE EXCEPTION 'REWARD_UNAVAILABLE'; END IF;
  price := (receipt #>> '{reservation,unit_price_vnd}')::integer;
  IF price NOT BETWEEN 1 AND 39000 THEN RAISE EXCEPTION 'REWARD_PRICE_INELIGIBLE'; END IF;
  SELECT * INTO term FROM cbt_loyalty.ordinary_settlement_terms WHERE id=cbt_loyalty.ordinary_term_id((receipt #>> '{reservation,store_id}')::uuid,
    price,(receipt #>> '{reservation,created_at}')::timestamptz);
  IF term.id IS NULL THEN RAISE EXCEPTION 'REWARD_SETTLEMENT_UNAVAILABLE'; END IF;
  INSERT INTO cbt_loyalty.redemptions(reservation_id,card_id,listed_price_vnd,settlement_term_id,
    agreement_ref,settlement_basis,partner_settlement_vnd)
  VALUES (ticket_id,p_card,price,term.id,term.agreement_ref,term.settlement_basis,term.partner_amount_vnd);
  UPDATE cbt_loyalty.cards SET revision=revision+1,updated_at=clock_timestamp() WHERE id=p_card;
  RETURN jsonb_set(receipt,'{reservation,reward_pricing}',cbt_loyalty.reservation_pricing(ticket_id));
END;
$$;


CREATE FUNCTION cbt_loyalty.reservation_pricing(p_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp SET row_security=on AS $$
  SELECT jsonb_build_object('grossVnd',d.listed_price_vnd,'discountVnd',d.reward_discount_vnd,
    'customerPayableVnd',d.customer_payable_vnd,'fundingSource',d.funding_source,
    'partnerSettlementVnd',NULL::integer)
  FROM cbt_loyalty.redemptions d WHERE reservation_id=p_id
$$;

CREATE FUNCTION public.redeem_my_loyalty_v1(p_reward_id uuid,p_bag_id uuid,p_key uuid) RETURNS jsonb
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp SET row_security=on AS $$
  SELECT cbt_loyalty.hold_reward(p_reward_id,p_bag_id,p_key)
$$;

CREATE FUNCTION public.get_my_loyalty_eligible_bags_v1(p_after uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp SET row_security=on AS $$
DECLARE subject_id uuid := cbt_reservation.customer_subject();
BEGIN
  IF subject_id IS NULL THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='CUSTOMER_REQUIRED'; END IF;
  IF NOT EXISTS (SELECT FROM cbt_loyalty.cards c JOIN cbt_loyalty.rewards r ON r.card_id=c.id
    JOIN cbt_loyalty.campaigns p ON p.id=c.campaign_id
    WHERE c.customer_id=subject_id AND NOT c.closed AND NOT r.disputed
      AND p.redemption_ready AND NOT p.suspended AND p.starts_at<=statement_timestamp()
      AND NOT EXISTS (SELECT FROM cbt_loyalty.redemptions d WHERE d.card_id=c.id AND d.released_at IS NULL))
  THEN RETURN '[]'::jsonb; END IF;
  RETURN (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x."bagId"),'[]'::jsonb) FROM (
    SELECT b.id AS "bagId", b.store_id AS "storeId", b.title, s.name AS "storeName",
           b.rescue_price AS "listedPriceVnd", b.stock,
           b."reservationClosesAt" AS "reservationClosesAt",b.active_date AS "pickupDay"
    FROM public.catalog_reservation_bags_v1 b JOIN public.catalog_stores s ON s.id=b.store_id
    WHERE b.availability='open' AND b.stock>0 AND b.rescue_price BETWEEN 1 AND 39000
      AND cbt_loyalty.ordinary_term_id(b.store_id,b.rescue_price,statement_timestamp()) IS NOT NULL
      AND (p_after IS NULL OR b.id>p_after)
      AND (SELECT coalesce(sum(r.quantity),0) FROM cbt_reservation.reservations r
           WHERE r.customer_id=subject_id AND r.pickup_day=b.active_date AND r.cancelled_at IS NULL)<3
    ORDER BY b.id LIMIT 50
  ) x);
END;
$$;

CREATE FUNCTION public.admin_confirm_reward_no_show_v1(p_id uuid,p_revision integer,p_reason text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp SET row_security=on AS $$
DECLARE
  actor uuid := cbt_reservation.admin_subject();
  ticket record;
  hold cbt_loyalty.redemptions;
  pickup record;
BEGIN
  IF actor IS NULL THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='ADMIN_REQUIRED'; END IF;
  IF p_id IS NULL OR p_revision IS NULL OR p_revision<0 OR coalesce(char_length(btrim(p_reason)),0) NOT BETWEEN 1 AND 240
  THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='INVALID_NO_SHOW'; END IF;
  IF current_setting('transaction_isolation') <> 'read committed'
  THEN RAISE EXCEPTION USING ERRCODE='0A000',MESSAGE='READ_COMMITTED_REQUIRED'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_id::text,53001));
  SELECT customer_id,cancelled_at,pickup_ends_at INTO ticket FROM cbt_reservation.reservations WHERE id=p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'RESERVATION_NOT_FOUND'; END IF;
  PERFORM cbt_loyalty.lock_account(ticket.customer_id);
  SELECT * INTO hold FROM cbt_loyalty.redemptions WHERE reservation_id=p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'RESERVATION_NOT_FOUND'; END IF;
  IF hold.released_reason='no_show' AND hold.released_by=actor
     AND hold.released_note=btrim(p_reason) AND hold.released_pickup_revision=p_revision THEN
    RETURN jsonb_build_object('state','no_show','releasedAt',hold.released_at,'replayed',true);
  END IF;
  SELECT revision,state INTO pickup FROM cbt_admin_lite.reconciliation_history
    WHERE reservation_id=p_id AND kind='pickup' ORDER BY revision DESC LIMIT 1;
  IF coalesce(pickup.revision,0)<>p_revision THEN RAISE EXCEPTION 'RECONCILIATION_CONFLICT'; END IF;
  IF hold.released_at IS NOT NULL OR ticket.cancelled_at IS NOT NULL
     OR clock_timestamp()<ticket.pickup_ends_at+interval '30 minutes'
     OR EXISTS (SELECT FROM cbt_pickup.reports WHERE reservation_id=p_id)
     OR EXISTS (SELECT FROM cbt_admin_lite.reconciliation_history WHERE reservation_id=p_id
                AND ((kind='pickup' AND state='confirmed' AND coalesce(fulfilled_quantity,1)>0)
                  OR (kind='payment' AND collected_amount_vnd>0)))
     OR NOT EXISTS (SELECT FROM cbt_loyalty.rewards WHERE card_id=hold.card_id AND redeemed_at IS NULL AND NOT disputed)
  THEN RAISE EXCEPTION 'RECONCILIATION_UNAVAILABLE'; END IF;
  UPDATE cbt_loyalty.redemptions SET released_at=clock_timestamp(),released_by=actor,
    released_reason='no_show',released_note=btrim(p_reason),released_pickup_revision=p_revision
    WHERE reservation_id=p_id RETURNING * INTO hold;
  UPDATE cbt_loyalty.cards SET revision=revision+1,updated_at=clock_timestamp() WHERE id=hold.card_id;
  RETURN jsonb_build_object('state','no_show','releasedAt',hold.released_at,'replayed',false);
END;
$$;

CREATE OR REPLACE FUNCTION cbt_reservation.reservation_result(p_row cbt_reservation.reservations)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
  SELECT (to_jsonb(p_row) - 'idempotency_key') || jsonb_build_object('status', CASE
    WHEN p_row.cancelled_at IS NOT NULL THEN 'cancelled'
    WHEN statement_timestamp() >= p_row.pickup_ends_at THEN 'expired'
    ELSE 'confirmed'
  END) || coalesce(
    (SELECT jsonb_build_object('reward_pricing',p) FROM cbt_loyalty.reservation_pricing(p_row.id) p
     WHERE p IS NOT NULL), '{}'::jsonb)
$$;

CREATE FUNCTION public.admin_review_loyalty_reward_v1(
  p_card uuid,p_expected_revision integer,p_action text,p_reason text,p_key uuid
) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp SET row_security=on AS $$
DECLARE
  actor uuid := cbt_reservation.admin_subject();
  card cbt_loyalty.cards;
  reward cbt_loyalty.rewards;
  event cbt_loyalty.reward_review_history;
  replayed boolean;
BEGIN
  IF actor IS NULL THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='ADMIN_REQUIRED'; END IF;
  IF current_setting('transaction_isolation')<>'read committed'
  THEN RAISE EXCEPTION USING ERRCODE='0A000',MESSAGE='READ_COMMITTED_REQUIRED'; END IF;
  IF p_card IS NULL OR p_key IS NULL OR p_expected_revision IS NULL OR p_expected_revision NOT BETWEEN 0 AND 2147483646
    OR p_action IS NULL OR p_action NOT IN ('keep_dispute','clear_dispute')
    OR coalesce(char_length(btrim(p_reason)),0) NOT BETWEEN 1 AND 240
  THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='INVALID_REWARD_REVIEW'; END IF;
  SELECT * INTO card FROM cbt_loyalty.cards WHERE id=p_card;
  IF NOT FOUND THEN RAISE EXCEPTION 'REWARD_UNAVAILABLE'; END IF;
  PERFORM cbt_loyalty.lock_account(card.customer_id);
  SELECT * INTO event FROM cbt_loyalty.reward_review_history WHERE card_id=p_card AND idempotency_key=p_key;
  replayed := FOUND;
  IF replayed THEN
    IF (event.actor_id,event.expected_card_revision,event.action,event.reason)
       IS DISTINCT FROM (actor,p_expected_revision,p_action,btrim(p_reason))
    THEN RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT'; END IF;
  ELSE
    SELECT * INTO card FROM cbt_loyalty.cards WHERE id=p_card;
    SELECT * INTO reward FROM cbt_loyalty.rewards WHERE card_id=p_card;
    IF NOT FOUND THEN RAISE EXCEPTION 'REWARD_UNAVAILABLE'; END IF;
    IF card.revision<>p_expected_revision THEN RAISE EXCEPTION 'RECONCILIATION_CONFLICT'; END IF;
    IF NOT reward.disputed THEN RAISE EXCEPTION 'RECONCILIATION_UNAVAILABLE'; END IF;
    IF p_action='clear_dispute' THEN
      IF reward.redeemed_at IS NOT NULL
        OR EXISTS (SELECT FROM cbt_loyalty.ledger WHERE card_id=p_card AND reason='reward_evidence_conflict')
        OR EXISTS (
          SELECT FROM cbt_loyalty.ledger l JOIN cbt_reservation.reservations t ON t.id=l.reservation_id
          LEFT JOIN LATERAL (
            SELECT state,fulfilled_quantity FROM cbt_admin_lite.reconciliation_history
            WHERE reservation_id=t.id AND kind='pickup' ORDER BY revision DESC LIMIT 1
          ) pickup ON true
          LEFT JOIN LATERAL (
            SELECT state,collected_amount_vnd FROM cbt_admin_lite.reconciliation_history
            WHERE reservation_id=t.id AND kind='payment' ORDER BY revision DESC LIMIT 1
          ) payment ON true
          WHERE l.card_id=p_card AND l.outcome='earned' AND (
            t.cancelled_at IS NOT NULL OR pickup.state IS DISTINCT FROM 'confirmed'
            OR coalesce(pickup.fulfilled_quantity,1)<>t.quantity
            OR payment.state IS DISTINCT FROM 'reconciled'
            OR payment.collected_amount_vnd IS DISTINCT FROM t.total_price_vnd)
        ) THEN RAISE EXCEPTION 'RECONCILIATION_UNAVAILABLE'; END IF;
      UPDATE cbt_loyalty.rewards SET disputed=false WHERE card_id=p_card;
    END IF;
    INSERT INTO cbt_loyalty.reward_review_history(card_id,idempotency_key,expected_card_revision,actor_id,action,reason)
      VALUES (p_card,p_key,p_expected_revision,actor,p_action,btrim(p_reason)) RETURNING * INTO event;
    UPDATE cbt_loyalty.cards SET revision=event.revision,updated_at=clock_timestamp() WHERE id=p_card;
  END IF;
  RETURN jsonb_build_object('cardId',event.card_id,'cardRevision',event.revision,
    'action',event.action,'recordedAt',event.recorded_at,'replayed',replayed);
END;
$$;

CREATE FUNCTION public.get_my_loyalty_v1() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp SET row_security=on AS $$
DECLARE
  subject_id uuid := cbt_reservation.customer_subject();
  campaign cbt_loyalty.campaigns;
  card cbt_loyalty.cards;
  reward jsonb;
  sources jsonb := '[]';
  confirmed integer;
  pending integer := 0;
  revoked_at timestamptz;
  earning_open boolean;
BEGIN
  IF subject_id IS NULL THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='CUSTOMER_REQUIRED'; END IF;
  SELECT * INTO campaign FROM cbt_loyalty.campaigns p
    WHERE p.starts_at<=statement_timestamp() AND ((p.enabled AND (
      (p.redemption_ready AND cbt_loyalty.has_reward_settlement(statement_timestamp()))
      OR EXISTS (SELECT FROM cbt_loyalty.cards c WHERE c.campaign_id=p.id AND c.customer_id=subject_id AND NOT c.closed)
    )) OR EXISTS (
      SELECT FROM cbt_loyalty.cards c JOIN cbt_loyalty.rewards r ON r.card_id=c.id
      WHERE c.campaign_id=p.id AND c.customer_id=subject_id AND NOT c.closed))
    ORDER BY EXISTS (SELECT FROM cbt_loyalty.cards c JOIN cbt_loyalty.rewards r ON r.card_id=c.id
        WHERE c.campaign_id=p.id AND c.customer_id=subject_id AND NOT c.closed) DESC,
      p.enabled DESC,p.starts_at DESC,p.id LIMIT 1;
  SELECT * INTO card FROM cbt_loyalty.cards c
    WHERE c.campaign_id=campaign.id AND c.customer_id=subject_id AND NOT c.closed;
  earning_open := campaign.id IS NOT NULL AND campaign.enabled AND campaign.redemption_ready AND NOT campaign.suspended
    AND cbt_loyalty.has_reward_settlement(statement_timestamp())
    AND (campaign.ends_at IS NULL OR campaign.ends_at>statement_timestamp());
  confirmed := coalesce(card.stamps,0);
  IF confirmed=3 THEN
    SELECT jsonb_build_object('id',r.card_id,'state',CASE WHEN r.disputed THEN 'review_required'
      WHEN EXISTS (SELECT FROM cbt_loyalty.redemptions d WHERE d.card_id=r.card_id AND d.released_at IS NULL)
      THEN 'held' ELSE 'available' END,'maxListedPriceVnd',39000)
      INTO STRICT reward FROM cbt_loyalty.rewards r WHERE r.card_id=card.id AND r.redeemed_at IS NULL;
  ELSIF earning_open AND card.id IS NOT NULL THEN
    WITH active_sources AS (
      SELECT l.reservation_id,l.stamps,l.recorded_at,
             coalesce(sum(l.stamps) OVER (ORDER BY l.recorded_at,l.reservation_id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING),0) AS prior
      FROM cbt_loyalty.ledger l WHERE l.card_id=card.id AND l.outcome='pending' AND NOT EXISTS (
        SELECT FROM cbt_loyalty.ledger x WHERE x.reservation_id=l.reservation_id AND x.outcome IN ('earned','revoked','skipped'))
    ), visible AS (
      SELECT reservation_id,recorded_at,least(stamps,3-confirmed-prior) AS slots FROM active_sources WHERE prior<3-confirmed
    )
    SELECT coalesce(sum(slots),0),coalesce(jsonb_agg(jsonb_build_object('sourceId',reservation_id,'slots',slots)
      ORDER BY recorded_at,reservation_id),'[]'::jsonb) INTO pending,sources FROM visible;
  END IF;
  SELECT max(recorded_at) INTO revoked_at FROM cbt_loyalty.ledger WHERE card_id=card.id AND outcome='revoked';
  RETURN jsonb_build_object('customerId',subject_id,'campaignId',campaign.id,'cardId',card.id,
    'cycle',CASE WHEN campaign.id IS NOT NULL THEN coalesce(card.cycle,1) END,
    'stamps',confirmed,'stampsRequired',3,'reward',reward,'updatedAt',card.updated_at,
    'confirmedStamps',confirmed,'pendingStamps',pending,'displayedStamps',confirmed+pending,
    'cardRevision',card.revision,'pendingSources',sources,'lastProvisionalRevocationAt',revoked_at,
    'earningOpen',earning_open,'confirmationPending',confirmed<3 AND confirmed+pending=3,
    'state',CASE WHEN campaign.id IS NULL THEN 'inactive' WHEN confirmed=3 THEN 'complete' ELSE 'earning' END);
END;
$$;

CREATE FUNCTION cbt_loyalty.guard_zero_reward_payment() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp SET row_security=on AS $$
BEGIN
  IF NEW.kind='payment' AND NEW.state='reconciled' AND NEW.collected_amount_vnd<>0
     AND EXISTS (SELECT FROM cbt_loyalty.redemptions WHERE reservation_id=NEW.reservation_id)
  THEN RAISE EXCEPTION 'REWARD_PAYMENT_MUST_BE_ZERO'; END IF;
  RETURN NEW;
END;
$$;

CREATE FUNCTION public.admin_reward_pricing_v1(p_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp SET row_security=on AS $$
BEGIN
  IF cbt_reservation.admin_subject() IS NULL
  THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='ADMIN_REQUIRED'; END IF;
  RETURN (SELECT cbt_loyalty.reservation_pricing(p_id) || jsonb_build_object(
    'partnerSettlementVnd',d.partner_settlement_vnd,'agreementRef',d.agreement_ref,
    'settlementBasis',d.settlement_basis,'settlementState',CASE
      WHEN o.reservation_id IS NOT NULL THEN 'recognized'
      WHEN d.released_at IS NOT NULL THEN 'released' ELSE 'pending_fulfillment' END,
    'vnvhFundingObligationVnd',o.vnvh_funding_obligation_vnd)
  FROM cbt_loyalty.redemptions d LEFT JOIN cbt_loyalty.settlement_obligations o
    ON o.reservation_id=d.reservation_id WHERE d.reservation_id=p_id);
END;
$$;
CREATE OR REPLACE FUNCTION public.claim_reservation_confirmation_v1()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp SET row_security = on
AS $$
DECLARE
  checked_at timestamptz := clock_timestamp();
  job cbt_email.reservation_confirmation;
  ticket record;
  current_email text;
  reward_discount integer;
  new_lease uuid := gen_random_uuid();
BEGIN
  SELECT * INTO job FROM cbt_email.reservation_confirmation
  WHERE state = 'pending' AND next_attempt_at <= checked_at
    AND (lease_until IS NULL OR lease_until <= checked_at)
  ORDER BY next_attempt_at, reservation_id LIMIT 1 FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN RETURN NULL; END IF;

  SELECT customer_id, bag_title, store_name, pickup_address, quantity, total_price_vnd,
         pickup_starts_at, pickup_ends_at, cancelled_at
    INTO STRICT ticket FROM cbt_reservation.reservations WHERE id = job.reservation_id;
  SELECT email INTO current_email FROM auth.users WHERE id = ticket.customer_id
    AND email_confirmed_at IS NOT NULL;
  IF job.attempts >= 5 OR checked_at >= job.queued_at + interval '6 hours'
     OR ticket.cancelled_at IS NOT NULL OR ticket.pickup_ends_at <= checked_at
     OR current_email IS NULL OR length(btrim(current_email)) NOT BETWEEN 3 AND 254
     OR (job.recipient IS NOT NULL AND job.recipient IS DISTINCT FROM current_email)
  THEN
    UPDATE cbt_email.reservation_confirmation SET state = 'failed', recipient = NULL,
      lease = NULL, lease_until = NULL WHERE reservation_id = job.reservation_id;
    RETURN jsonb_build_object('skipped', true);
  END IF;

  UPDATE cbt_email.reservation_confirmation SET attempts = attempts + 1, recipient = current_email,
    lease = new_lease, lease_until = checked_at + interval '2 minutes'
    WHERE reservation_id = job.reservation_id;
  SELECT (cbt_loyalty.reservation_pricing(job.reservation_id)->>'discountVnd')::integer INTO reward_discount;
  RETURN jsonb_build_object('reservationId', job.reservation_id, 'lease', new_lease, 'to', current_email,
    'bagTitle', ticket.bag_title, 'storeName', ticket.store_name, 'pickupAddress', ticket.pickup_address,
    'quantity', ticket.quantity, 'totalVnd', ticket.total_price_vnd,
    'pickupStartsAt', ticket.pickup_starts_at, 'pickupEndsAt', ticket.pickup_ends_at)
    || CASE WHEN reward_discount IS NULL THEN '{}'::jsonb ELSE
      jsonb_build_object('rewardDiscountVnd',reward_discount,'customerPayableVnd',0) END;
END;
$$;

CREATE TRIGGER loyalty_guard_zero_reward_payment BEFORE INSERT ON cbt_admin_lite.reconciliation_history
  FOR EACH ROW EXECUTE FUNCTION cbt_loyalty.guard_zero_reward_payment();

CREATE TRIGGER loyalty_observe_report AFTER INSERT ON cbt_pickup.reports
  FOR EACH ROW EXECUTE FUNCTION cbt_loyalty.observe_report();
CREATE TRIGGER loyalty_observe_reconciliation AFTER INSERT ON cbt_admin_lite.reconciliation_history
  FOR EACH ROW EXECUTE FUNCTION cbt_loyalty.observe_reconciliation();
CREATE TRIGGER loyalty_release_cancelled_reward AFTER UPDATE OF cancelled_at ON cbt_reservation.reservations
  FOR EACH ROW WHEN (OLD.cancelled_at IS NULL AND NEW.cancelled_at IS NOT NULL)
  EXECUTE FUNCTION cbt_loyalty.release_cancelled_reward();

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA cbt_loyalty FROM PUBLIC, anon, authenticated, authenticator, service_role;
REVOKE ALL ON FUNCTION public.get_my_loyalty_v1() FROM PUBLIC, anon, authenticated, authenticator, service_role;
REVOKE ALL ON FUNCTION public.report_store_pickup_quantity_v1(uuid,uuid,uuid,timestamptz,uuid,integer),
  public.admin_reconcile_quantity_v1(uuid,text,text,integer,text,text,integer,uuid,integer),
  public.admin_confirm_reward_no_show_v1(uuid,integer,text),
  public.redeem_my_loyalty_v1(uuid,uuid,uuid),public.get_my_loyalty_eligible_bags_v1(uuid)
  FROM PUBLIC, anon, authenticated, authenticator, service_role;
GRANT EXECUTE ON FUNCTION public.report_store_pickup_quantity_v1(uuid,uuid,uuid,timestamptz,uuid,integer) TO service_role;
REVOKE ALL ON FUNCTION public.admin_reward_pricing_v1(uuid),
  public.admin_review_loyalty_reward_v1(uuid,integer,text,text,uuid)
  FROM PUBLIC, anon, authenticated, authenticator, service_role;
GRANT EXECUTE ON FUNCTION public.admin_reward_pricing_v1(uuid),
  public.admin_review_loyalty_reward_v1(uuid,integer,text,text,uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_loyalty_v1(),public.admin_confirm_reward_no_show_v1(uuid,integer,text),
  public.admin_reconcile_quantity_v1(uuid,text,text,integer,text,text,integer,uuid,integer),
  public.redeem_my_loyalty_v1(uuid,uuid,uuid),public.get_my_loyalty_eligible_bags_v1(uuid) TO authenticated;
GRANT USAGE ON SCHEMA cbt_loyalty TO cbt_reservation_api;
GRANT EXECUTE ON FUNCTION cbt_loyalty.reservation_pricing(uuid) TO cbt_reservation_api;
GRANT SELECT ON public.catalog_reservation_bags_v1,public.catalog_stores TO cbt_loyalty_engine;
GRANT cbt_pickup_api,cbt_admin_lite_api TO CURRENT_USER WITH SET TRUE, INHERIT FALSE GRANTED BY CURRENT_USER;
GRANT CREATE ON SCHEMA public TO cbt_pickup_api,cbt_admin_lite_api;
ALTER FUNCTION public.report_store_pickup_quantity_v1(uuid,uuid,uuid,timestamptz,uuid,integer) OWNER TO cbt_pickup_api;
ALTER FUNCTION public.admin_reconcile_quantity_v1(uuid,text,text,integer,text,text,integer,uuid,integer) OWNER TO cbt_admin_lite_api;
REVOKE CREATE ON SCHEMA public FROM cbt_pickup_api,cbt_admin_lite_api;
REVOKE cbt_pickup_api,cbt_admin_lite_api FROM CURRENT_USER GRANTED BY CURRENT_USER;
GRANT cbt_loyalty_engine TO CURRENT_USER WITH SET TRUE, INHERIT FALSE GRANTED BY CURRENT_USER;
GRANT CREATE ON SCHEMA cbt_loyalty,public TO cbt_loyalty_engine;
ALTER FUNCTION public.admin_reward_pricing_v1(uuid) OWNER TO cbt_loyalty_engine;
ALTER FUNCTION public.admin_review_loyalty_reward_v1(uuid,integer,text,text,uuid) OWNER TO cbt_loyalty_engine;
ALTER FUNCTION cbt_loyalty.guard_zero_reward_payment() OWNER TO cbt_loyalty_engine;
ALTER FUNCTION cbt_loyalty.observe_report() OWNER TO cbt_loyalty_engine;
ALTER FUNCTION cbt_loyalty.ordinary_term_id(uuid,integer,timestamptz) OWNER TO cbt_loyalty_engine;
ALTER FUNCTION cbt_loyalty.has_reward_settlement(timestamptz) OWNER TO cbt_loyalty_engine;
ALTER FUNCTION cbt_loyalty.reservation_pricing(uuid) OWNER TO cbt_loyalty_engine;
ALTER FUNCTION public.redeem_my_loyalty_v1(uuid,uuid,uuid) OWNER TO cbt_loyalty_engine;
ALTER FUNCTION public.get_my_loyalty_eligible_bags_v1(uuid) OWNER TO cbt_loyalty_engine;
ALTER FUNCTION public.admin_confirm_reward_no_show_v1(uuid,integer,text) OWNER TO cbt_loyalty_engine;
ALTER FUNCTION cbt_loyalty.lock_account(uuid) OWNER TO cbt_loyalty_engine;
ALTER FUNCTION cbt_loyalty.observe_reconciliation() OWNER TO cbt_loyalty_engine;
ALTER FUNCTION cbt_loyalty.release_cancelled_reward() OWNER TO cbt_loyalty_engine;
ALTER FUNCTION cbt_loyalty.hold_reward(uuid,uuid,uuid) OWNER TO cbt_loyalty_engine;
ALTER FUNCTION public.get_my_loyalty_v1() OWNER TO cbt_loyalty_engine;
SET LOCAL ROLE cbt_loyalty_engine;
GRANT EXECUTE ON FUNCTION cbt_loyalty.reservation_pricing(uuid) TO postgres;
RESET ROLE;
REVOKE CREATE ON SCHEMA cbt_loyalty,public FROM cbt_loyalty_engine;
REVOKE cbt_loyalty_engine FROM CURRENT_USER GRANTED BY CURRENT_USER;
COMMIT;
