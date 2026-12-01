-- Review candidate. Requires Reservation Core, PR05.4 and Partner Publication.
BEGIN;
SET LOCAL search_path = pg_catalog;

DO $$
BEGIN
  IF current_user <> 'postgres'
     OR NOT EXISTS (SELECT FROM pg_trigger
       WHERE tgrelid='cbt_reservation.reservations'::regclass
         AND tgname='require_active_reservation_store' AND tgenabled IN ('O','A'))
     OR (SELECT count(*) FROM pg_class
       WHERE oid IN ('cbt_reservation.reservations'::regclass,'cbt_admin_lite.reconciliation_history'::regclass)
         AND relowner=current_user::regrole AND relrowsecurity AND relforcerowsecurity) <> 2 THEN
    RAISE EXCEPTION 'Verified Reservation Core, Partner Publication and PR05.4 owner required';
  END IF;
END;
$$;

CREATE ROLE cbt_loyalty_engine NOLOGIN NOINHERIT NOBYPASSRLS;
CREATE SCHEMA cbt_loyalty;
REVOKE ALL ON SCHEMA cbt_loyalty FROM PUBLIC, anon, authenticated, authenticator, service_role;
GRANT USAGE ON SCHEMA cbt_loyalty, cbt_reservation, cbt_admin_lite TO cbt_loyalty_engine;

CREATE TABLE cbt_loyalty.campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  starts_at timestamptz NOT NULL CHECK (isfinite(starts_at)),
  enabled boolean NOT NULL DEFAULT false,
  -- Explicit policy gates. Leave disabled pending Product Owner decisions.
  whole_reservation_pickup boolean NOT NULL DEFAULT false,
  discard_overflow boolean NOT NULL DEFAULT false,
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
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (campaign_id,customer_id,cycle)
);
CREATE UNIQUE INDEX loyalty_one_current_card ON cbt_loyalty.cards(campaign_id,customer_id) WHERE NOT closed;

-- A card's primary key is its only reward identity. A hold is derived from its open redemption.
CREATE TABLE cbt_loyalty.rewards (
  card_id uuid PRIMARY KEY REFERENCES cbt_loyalty.cards(id) ON DELETE RESTRICT,
  issued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  redeemed_at timestamptz CHECK (redeemed_at >= issued_at)
);

CREATE TABLE cbt_loyalty.redemptions (
  reservation_id uuid PRIMARY KEY REFERENCES cbt_reservation.reservations(id) ON DELETE RESTRICT,
  card_id uuid NOT NULL REFERENCES cbt_loyalty.rewards(card_id) ON DELETE RESTRICT,
  listed_price_vnd integer NOT NULL CHECK (listed_price_vnd BETWEEN 1 AND 39000),
  reward_discount_vnd integer GENERATED ALWAYS AS (listed_price_vnd) STORED,
  customer_payable_vnd integer GENERATED ALWAYS AS (0) STORED,
  released_at timestamptz
);
CREATE UNIQUE INDEX loyalty_one_open_redemption ON cbt_loyalty.redemptions(card_id) WHERE released_at IS NULL;

CREATE TABLE cbt_loyalty.ledger (
  campaign_id uuid NOT NULL REFERENCES cbt_loyalty.campaigns(id) ON DELETE RESTRICT,
  reservation_id uuid NOT NULL REFERENCES cbt_reservation.reservations(id) ON DELETE RESTRICT,
  card_id uuid REFERENCES cbt_loyalty.cards(id) ON DELETE RESTRICT,
  pickup_revision integer NOT NULL CHECK (pickup_revision >= 0),
  payment_revision integer NOT NULL CHECK (payment_revision >= 0),
  outcome text NOT NULL CHECK (outcome IN ('earned','review_required')),
  stamps smallint NOT NULL CHECK (stamps BETWEEN 0 AND 3),
  reason text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (campaign_id,reservation_id,pickup_revision,payment_revision),
  CHECK ((outcome = 'earned') = (stamps > 0 AND card_id IS NOT NULL)),
  CHECK (pickup_revision > 0 OR payment_revision > 0),
  CHECK (outcome <> 'earned' OR (pickup_revision > 0 AND payment_revision > 0)),
  CHECK (outcome = 'earned' OR stamps = 0)
);
CREATE UNIQUE INDEX loyalty_one_earn_per_reservation ON cbt_loyalty.ledger(reservation_id) WHERE outcome = 'earned';

DO $$
DECLARE relation regclass;
BEGIN
  FOREACH relation IN ARRAY ARRAY[
    'cbt_loyalty.campaigns'::regclass,'cbt_loyalty.cards'::regclass,'cbt_loyalty.rewards'::regclass,
    'cbt_loyalty.redemptions'::regclass,'cbt_loyalty.ledger'::regclass
  ] LOOP
    EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY',relation);
    EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY',relation);
    EXECUTE format('REVOKE ALL ON TABLE %s FROM PUBLIC, anon, authenticated, authenticator, service_role',relation);
    EXECUTE format('CREATE POLICY loyalty_engine_access ON %s TO cbt_loyalty_engine USING (true) WITH CHECK (true)',relation);
  END LOOP;
END;
$$;
GRANT SELECT ON ALL TABLES IN SCHEMA cbt_loyalty TO cbt_loyalty_engine;
GRANT INSERT ON cbt_loyalty.cards,cbt_loyalty.rewards,cbt_loyalty.redemptions,cbt_loyalty.ledger TO cbt_loyalty_engine;
GRANT UPDATE (stamps,closed,updated_at) ON cbt_loyalty.cards TO cbt_loyalty_engine;
GRANT UPDATE (redeemed_at) ON cbt_loyalty.rewards TO cbt_loyalty_engine;
GRANT UPDATE (released_at) ON cbt_loyalty.redemptions TO cbt_loyalty_engine;
GRANT SELECT (id,customer_id,created_at,cancelled_at,quantity,total_price_vnd)
  ON cbt_reservation.reservations TO cbt_loyalty_engine;
GRANT SELECT (reservation_id,kind,revision,state,collected_amount_vnd,recorded_at)
  ON cbt_admin_lite.reconciliation_history TO cbt_loyalty_engine;
CREATE POLICY loyalty_engine_ticket_read ON cbt_reservation.reservations FOR SELECT TO cbt_loyalty_engine USING (true);
CREATE POLICY loyalty_engine_history_read ON cbt_admin_lite.reconciliation_history FOR SELECT TO cbt_loyalty_engine USING (true);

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

CREATE FUNCTION cbt_loyalty.observe_reconciliation() RETURNS trigger
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET row_security = on AS $$
DECLARE
  ticket record;
  campaign cbt_loyalty.campaigns;
  card cbt_loyalty.cards;
  hold cbt_loyalty.redemptions;
  pickup record;
  payment record;
  credited integer;
  review_reason text;
  prior_campaign uuid;
BEGIN
  SELECT id,customer_id,created_at,cancelled_at,quantity,total_price_vnd INTO STRICT ticket
    FROM cbt_reservation.reservations WHERE id=NEW.reservation_id;
  PERFORM cbt_loyalty.lock_account(ticket.customer_id);
  SELECT * INTO hold FROM cbt_loyalty.redemptions WHERE reservation_id=ticket.id;
  IF FOUND THEN
    SELECT * INTO STRICT card FROM cbt_loyalty.cards WHERE id=hold.card_id;
    SELECT * INTO STRICT campaign FROM cbt_loyalty.campaigns WHERE id=card.campaign_id;
  ELSE
    SELECT campaign_id INTO prior_campaign FROM cbt_loyalty.ledger
      WHERE reservation_id=ticket.id AND outcome='earned';
    SELECT * INTO campaign FROM cbt_loyalty.campaigns
      WHERE id=prior_campaign OR (prior_campaign IS NULL AND enabled AND starts_at<=NEW.recorded_at);
    IF NOT FOUND THEN RETURN NEW; END IF;
  END IF;
  SELECT revision,state,recorded_at INTO pickup FROM cbt_admin_lite.reconciliation_history
    WHERE reservation_id=ticket.id AND kind='pickup' ORDER BY revision DESC LIMIT 1;
  SELECT revision,state,recorded_at,collected_amount_vnd INTO payment FROM cbt_admin_lite.reconciliation_history
    WHERE reservation_id=ticket.id AND kind='payment' ORDER BY revision DESC LIMIT 1;

  IF hold.reservation_id IS NOT NULL THEN
    IF hold.released_at IS NULL AND NEW.kind='pickup' AND NEW.state='confirmed' AND NEW.revision=1
      AND ticket.cancelled_at IS NULL THEN
      UPDATE cbt_loyalty.rewards SET redeemed_at=clock_timestamp()
        WHERE card_id=card.id AND redeemed_at IS NULL;
      IF FOUND THEN
        UPDATE cbt_loyalty.cards SET closed=true,updated_at=clock_timestamp() WHERE id=card.id;
        INSERT INTO cbt_loyalty.cards(campaign_id,customer_id,cycle)
          VALUES (card.campaign_id,card.customer_id,card.cycle+1);
      END IF;
    END IF;
    IF NEW.kind='payment' OR NEW.revision>1 THEN review_reason := 'reward_reconciliation_review'; END IF;
  ELSE
    IF pickup.revision IS NULL OR payment.revision IS NULL THEN RETURN NEW; END IF;
    IF EXISTS (SELECT FROM cbt_loyalty.ledger WHERE reservation_id=ticket.id AND outcome='earned') THEN
      review_reason := 'post_award_revision';
    ELSIF ticket.cancelled_at IS NOT NULL OR pickup.state<>'confirmed' OR payment.state<>'reconciled' THEN
      RETURN NEW;
    ELSIF ticket.created_at<campaign.starts_at OR pickup.recorded_at<campaign.starts_at
       OR payment.recorded_at<campaign.starts_at THEN
      review_reason := 'activation_boundary';
    ELSIF ticket.total_price_vnd<=0 THEN
      RETURN NEW;
    ELSIF payment.collected_amount_vnd<>ticket.total_price_vnd THEN
      review_reason := 'collection_mismatch';
    ELSIF pickup.revision>1 OR payment.revision>1 THEN
      review_reason := 'prior_reconciliation_correction';
    ELSIF ticket.quantity>1 AND NOT campaign.whole_reservation_pickup THEN
      review_reason := 'collected_quantity_unverified';
    ELSE
      SELECT * INTO card FROM cbt_loyalty.cards
        WHERE campaign_id=campaign.id AND customer_id=ticket.customer_id AND NOT closed;
      credited := least(ticket.quantity,3-coalesce(card.stamps,0));
      IF credited=0 THEN
        review_reason := 'card_already_complete';
      ELSIF credited<ticket.quantity AND NOT campaign.discard_overflow THEN
        review_reason := 'overflow_policy_pending';
      ELSE
        IF card.id IS NULL THEN
          INSERT INTO cbt_loyalty.cards(campaign_id,customer_id) VALUES (campaign.id,ticket.customer_id)
            RETURNING * INTO card;
        END IF;
        INSERT INTO cbt_loyalty.ledger(campaign_id,reservation_id,card_id,pickup_revision,payment_revision,outcome,stamps,reason)
          VALUES (campaign.id,ticket.id,card.id,pickup.revision,payment.revision,'earned',credited,'paid_and_collected');
        UPDATE cbt_loyalty.cards SET stamps=stamps+credited,updated_at=clock_timestamp()
          WHERE id=card.id RETURNING * INTO card;
        IF card.stamps=3 THEN INSERT INTO cbt_loyalty.rewards(card_id) VALUES (card.id); END IF;
      END IF;
    END IF;
  END IF;
  IF review_reason IS NOT NULL THEN
    INSERT INTO cbt_loyalty.ledger(campaign_id,reservation_id,card_id,pickup_revision,payment_revision,outcome,stamps,reason)
      VALUES (campaign.id,ticket.id,card.id,coalesce(pickup.revision,0),coalesce(payment.revision,0),'review_required',0,review_reason);
  END IF;
  RETURN NEW;
END;
$$;

CREATE FUNCTION cbt_loyalty.release_cancelled_reward() RETURNS trigger
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET row_security = on AS $$
BEGIN
  -- A held reservation is already serialized with redemption by the existing reservation locks.
  UPDATE cbt_loyalty.redemptions d SET released_at=NEW.cancelled_at
    WHERE d.reservation_id=NEW.id AND d.released_at IS NULL
      AND EXISTS (SELECT FROM cbt_loyalty.rewards r WHERE r.card_id=d.card_id AND r.redeemed_at IS NULL);
  RETURN NEW;
END;
$$;

-- Private prototype. No PostgREST or BFF grant. Ordinary reservation/email pricing remains gross.
CREATE FUNCTION cbt_loyalty.hold_reward(p_card uuid,p_bag uuid,p_key uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET row_security = on AS $$
DECLARE
  subject_id uuid := cbt_reservation.customer_subject();
  receipt jsonb;
  ticket_id uuid;
  price integer;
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
  IF NOT campaign.enabled OR NOT campaign.redemption_ready OR campaign.starts_at>clock_timestamp()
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
  IF NOT campaign.enabled OR NOT campaign.redemption_ready OR campaign.starts_at>clock_timestamp()
    THEN RAISE EXCEPTION 'REDEMPTION_DISABLED'; END IF;
  IF NOT EXISTS (SELECT FROM cbt_loyalty.rewards WHERE card_id=p_card AND redeemed_at IS NULL)
    OR EXISTS (SELECT FROM cbt_loyalty.redemptions WHERE card_id=p_card AND released_at IS NULL)
    THEN RAISE EXCEPTION 'REWARD_UNAVAILABLE'; END IF;
  price := (receipt #>> '{reservation,unit_price_vnd}')::integer;
  IF price NOT BETWEEN 1 AND 39000 THEN RAISE EXCEPTION 'REWARD_PRICE_INELIGIBLE'; END IF;
  INSERT INTO cbt_loyalty.redemptions(reservation_id,card_id,listed_price_vnd) VALUES (ticket_id,p_card,price);
  RETURN receipt;
END;
$$;

CREATE FUNCTION public.get_my_loyalty_v1() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET row_security = on AS $$
DECLARE
  subject_id uuid := cbt_reservation.customer_subject();
  selected_campaign_id uuid;
  card cbt_loyalty.cards;
  reward jsonb;
BEGIN
  IF subject_id IS NULL THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='CUSTOMER_REQUIRED'; END IF;
  SELECT id INTO selected_campaign_id FROM cbt_loyalty.campaigns WHERE enabled AND starts_at<=statement_timestamp();
  SELECT c.* INTO card FROM cbt_loyalty.cards c
    WHERE c.campaign_id=selected_campaign_id AND c.customer_id=subject_id AND NOT c.closed;
  IF card.stamps=3 THEN
    SELECT jsonb_build_object('id',r.card_id,'state',CASE WHEN EXISTS (
        SELECT FROM cbt_loyalty.redemptions d WHERE d.card_id=r.card_id AND d.released_at IS NULL
      ) THEN 'held' ELSE 'available' END,'maxListedPriceVnd',39000)
      INTO STRICT reward FROM cbt_loyalty.rewards r WHERE r.card_id=card.id AND r.redeemed_at IS NULL;
  END IF;
  RETURN jsonb_build_object('customerId',subject_id,'campaignId',selected_campaign_id,'cardId',card.id,
    'cycle',CASE WHEN selected_campaign_id IS NOT NULL THEN coalesce(card.cycle,1) END,
    'stamps',coalesce(card.stamps,0),'stampsRequired',3,'reward',reward,'updatedAt',card.updated_at,
    'state',CASE WHEN selected_campaign_id IS NULL THEN 'inactive' WHEN card.stamps=3 THEN 'complete' ELSE 'earning' END);
END;
$$;

CREATE TRIGGER loyalty_observe_reconciliation AFTER INSERT ON cbt_admin_lite.reconciliation_history
  FOR EACH ROW EXECUTE FUNCTION cbt_loyalty.observe_reconciliation();
CREATE TRIGGER loyalty_release_cancelled_reward AFTER UPDATE OF cancelled_at ON cbt_reservation.reservations
  FOR EACH ROW WHEN (OLD.cancelled_at IS NULL AND NEW.cancelled_at IS NOT NULL)
  EXECUTE FUNCTION cbt_loyalty.release_cancelled_reward();

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA cbt_loyalty FROM PUBLIC, anon, authenticated, authenticator, service_role;
REVOKE ALL ON FUNCTION public.get_my_loyalty_v1() FROM PUBLIC, anon, authenticated, authenticator, service_role;
GRANT EXECUTE ON FUNCTION public.get_my_loyalty_v1() TO authenticated;
GRANT cbt_loyalty_engine TO CURRENT_USER WITH SET TRUE, INHERIT FALSE GRANTED BY CURRENT_USER;
GRANT CREATE ON SCHEMA cbt_loyalty,public TO cbt_loyalty_engine;
ALTER FUNCTION cbt_loyalty.lock_account(uuid) OWNER TO cbt_loyalty_engine;
ALTER FUNCTION cbt_loyalty.observe_reconciliation() OWNER TO cbt_loyalty_engine;
ALTER FUNCTION cbt_loyalty.release_cancelled_reward() OWNER TO cbt_loyalty_engine;
ALTER FUNCTION cbt_loyalty.hold_reward(uuid,uuid,uuid) OWNER TO cbt_loyalty_engine;
ALTER FUNCTION public.get_my_loyalty_v1() OWNER TO cbt_loyalty_engine;
REVOKE CREATE ON SCHEMA cbt_loyalty,public FROM cbt_loyalty_engine;
REVOKE cbt_loyalty_engine FROM CURRENT_USER GRANTED BY CURRENT_USER;
COMMIT;
