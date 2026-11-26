-- Partner publication and private Admin catalog. Review candidate.
BEGIN;
ALTER TABLE public.stores ADD COLUMN publication_state text NOT NULL DEFAULT 'DRAFT'
  CHECK (publication_state IN ('DRAFT','ACTIVE','INACTIVE'));

CREATE TABLE cbt_admin_lite.partner_publication_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE RESTRICT,
  actor_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  previous_state text NOT NULL, state text NOT NULL,
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 240),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((previous_state, state) IN (('DRAFT','ACTIVE'),('ACTIVE','INACTIVE'),('INACTIVE','ACTIVE')))
);
ALTER TABLE cbt_admin_lite.partner_publication_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE cbt_admin_lite.partner_publication_history FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cbt_admin_lite.partner_publication_history FROM PUBLIC, anon, authenticated, authenticator, service_role;
REVOKE ALL ON SEQUENCE cbt_admin_lite.partner_publication_history_id_seq FROM PUBLIC, anon, authenticated, authenticator, service_role;
CREATE POLICY partner_publication_insert ON cbt_admin_lite.partner_publication_history FOR INSERT TO CURRENT_USER
  WITH CHECK (actor_id = (SELECT cbt_reservation.admin_subject()));

CREATE OR REPLACE VIEW public.catalog_stores WITH (security_barrier=true) AS
 SELECT id,slug,name,category,distance_km,address,emoji,allergens,trust_badge,rating,review_count,created_at
 FROM public.stores WHERE publication_state='ACTIVE';
CREATE OR REPLACE VIEW public.catalog_rescue_bags WITH (security_barrier=true) AS
 SELECT b.id,b.store_id,b.title,b.original_price,b.min_value,b.rescue_price,b.stock,b.pickup_window,
        b.opens_at,b.closes_at,b.active_date,b.created_at
 FROM public.rescue_bags b JOIN public.stores s ON s.id=b.store_id
 JOIN cbt_reservation.bag_schedules schedule ON schedule.bag_id=b.id
 WHERE s.publication_state='ACTIVE';

-- Serialize fresh reservations with publication changes. Replay returns
-- before any INSERT. Any earlier stock decrement rolls back on rejection.
CREATE FUNCTION cbt_admin_lite.require_active_reservation_store()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog, pg_temp SET row_security=on AS $$
DECLARE checked_at timestamptz;
BEGIN
  PERFORM 1 FROM public.stores WHERE id=NEW.store_id AND publication_state='ACTIVE' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BAG_UNAVAILABLE'; END IF;
  -- Waiting for the store row can cross the reservation cutoff.
  checked_at := clock_timestamp();
  PERFORM 1 FROM cbt_reservation.bag_schedules
   WHERE bag_id=NEW.bag_id AND intake_state='open'
     AND checked_at >= published_at + interval '30 minutes'
     AND checked_at < pickup_starts_at - interval '15 minutes';
  IF NOT FOUND THEN RAISE EXCEPTION 'INTAKE_UNAVAILABLE'; END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION cbt_admin_lite.require_active_reservation_store()
  FROM PUBLIC, anon, authenticated, authenticator, service_role;
CREATE TRIGGER require_active_reservation_store BEFORE INSERT ON cbt_reservation.reservations
  FOR EACH ROW EXECUTE FUNCTION cbt_admin_lite.require_active_reservation_store();

CREATE FUNCTION public.admin_set_partner_publication_v1(p_store uuid,p_expected text,p_state text,p_reason text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog, pg_temp SET row_security=on AS $$
DECLARE actor uuid := cbt_reservation.admin_subject(); previous text;
BEGIN
  IF actor IS NULL THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='ADMIN_REQUIRED'; END IF;
  IF p_store IS NULL OR p_expected IS NULL OR p_state IS NULL
     OR (p_expected,p_state) NOT IN (('DRAFT','ACTIVE'),('ACTIVE','INACTIVE'),('INACTIVE','ACTIVE'))
     OR coalesce(char_length(btrim(p_reason)),0) NOT BETWEEN 1 AND 240
     OR p_reason ~ '[[:cntrl:]]'
  THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='INVALID_PARTNER_PUBLICATION'; END IF;
  SELECT publication_state INTO previous FROM public.stores WHERE id=p_store FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ADMIN_OBJECT_NOT_FOUND'; END IF;
  IF previous <> p_expected THEN RAISE EXCEPTION 'PARTNER_PUBLICATION_CONFLICT'; END IF;
  UPDATE public.stores SET publication_state=p_state WHERE id=p_store;
  INSERT INTO cbt_admin_lite.partner_publication_history(store_id,actor_id,previous_state,state,reason)
    VALUES(p_store,actor,previous,p_state,btrim(p_reason));
  RETURN jsonb_build_object('id',p_store,'publicationState',p_state);
END;
$$;

CREATE FUNCTION public.admin_list_partner_catalog_v1(p_kind text,p_store uuid,p_limit integer,p_offset integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path=pg_catalog, pg_temp SET row_security=on AS $$
BEGIN
  IF cbt_reservation.admin_subject() IS NULL THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='ADMIN_REQUIRED'; END IF;
  IF p_kind IS NULL OR p_kind NOT IN ('stores','bags')
     OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 5000
  THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='INVALID_ADMIN_FILTERS'; END IF;
  IF p_kind='stores' THEN
    RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id',s.id,'slug',s.slug,'name',s.name,
      'category',s.category,'address',s.address,'publicationState',s.publication_state) ORDER BY s.created_at,s.id),'[]')
      FROM (SELECT * FROM public.stores WHERE p_store IS NULL OR id=p_store
        ORDER BY created_at,id LIMIT p_limit OFFSET p_offset) s);
  END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id',b.id,'store_id',b.store_id,'title',b.title,
      'min_value',b.min_value,'rescue_price',b.rescue_price,'stock',b.stock,
      'active_date',coalesce((s.pickup_starts_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,b.active_date),
      'publicationState',partner.publication_state,'availability',CASE
        WHEN s.bag_id IS NULL THEN 'not_scheduled'
        WHEN s.intake_state='closed' OR statement_timestamp() >= s.pickup_starts_at-interval '15 minutes' THEN 'closed'
        WHEN s.intake_state='paused' THEN 'paused'
        WHEN statement_timestamp() < s.published_at+interval '30 minutes' THEN 'opens_later'
        WHEN b.stock=0 THEN 'sold_out' ELSE 'open' END,
      'pickupStartsAt',s.pickup_starts_at,'pickupEndsAt',s.pickup_ends_at,
      'reservationOpensAt',s.published_at+interval '30 minutes',
      'reservationClosesAt',s.pickup_starts_at-interval '15 minutes') ORDER BY b.created_at,b.id),'[]')
    FROM (SELECT * FROM public.rescue_bags WHERE p_store IS NULL OR store_id=p_store
      ORDER BY created_at,id LIMIT p_limit OFFSET p_offset) b
    JOIN public.stores partner ON partner.id=b.store_id
    LEFT JOIN cbt_reservation.bag_schedules s ON s.bag_id=b.id);
END;
$$;

CREATE FUNCTION public.admin_reservation_board_v2(p_day date,p_store uuid,p_status text,p_state text,
  p_pending_reports boolean,p_code text,p_limit integer,p_offset integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp SET row_security = on
AS $$
BEGIN
  IF cbt_reservation.admin_subject() IS NULL THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='ADMIN_REQUIRED'; END IF;
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 5000
    OR (p_code IS NOT NULL AND p_code !~ '^CBT-[A-F0-9]{12}$')
    OR (p_status IS NOT NULL AND p_status NOT IN ('confirmed','cancelled','expired'))
    OR (p_state IS NOT NULL AND p_state NOT IN ('pending','partial','completed'))
  THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='INVALID_ADMIN_FILTERS'; END IF;
  RETURN (WITH filtered AS MATERIALIZED (
    SELECT * FROM cbt_admin_lite.board b
    WHERE (p_store IS NULL OR b.store_id=p_store)
      AND (b.pickup_day=coalesce(p_day,(statement_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date)
           OR (p_day IS NULL AND p_code IS NOT NULL))
      AND (p_status IS NULL OR b.reservation_status=p_status)
      AND (p_state IS NULL OR b.reconciliation_state=p_state)
      AND (NOT coalesce(p_pending_reports,false) OR b.pending_report)
      AND (p_code IS NULL OR b.pickup_code=p_code)
  ), page AS (SELECT * FROM filtered ORDER BY created_at DESC,id DESC LIMIT p_limit OFFSET p_offset)
  SELECT jsonb_build_object(
    'items',coalesce((SELECT jsonb_agg(item || jsonb_build_object('status',reservation_status,
       'reconciliationState',reconciliation_state) ORDER BY created_at DESC,id DESC) FROM page),'[]'::jsonb),
    'summary', (SELECT jsonb_build_object(
      'confirmedReservations',count(*) FILTER (WHERE reservation_status='confirmed'),
      'reservedQuantity',coalesce(sum(quantity) FILTER (WHERE reservation_status='confirmed'),0),
      'pendingPickupReports',count(*) FILTER (WHERE pending_report),
      'officialPickupQuantity',coalesce(sum(quantity) FILTER (WHERE pickup_state='confirmed'),0),
      'cancelledReservations',count(*) FILTER (WHERE reservation_status='cancelled'),
      'expiredReservations',count(*) FILTER (WHERE reservation_status='expired'),
      'reconciledCollectedVnd',coalesce(sum(collected_amount_vnd) FILTER (WHERE payment_state='reconciled'),0))
      FROM filtered)));
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_partner_publication_v1(uuid,text,text,text),
  public.admin_list_partner_catalog_v1(text,uuid,integer,integer),
  public.admin_reservation_board_v2(date,uuid,text,text,boolean,text,integer,integer)
  FROM PUBLIC, anon, authenticated, authenticator, service_role;
GRANT EXECUTE ON FUNCTION public.admin_set_partner_publication_v1(uuid,text,text,text),
  public.admin_list_partner_catalog_v1(text,uuid,integer,integer),
  public.admin_reservation_board_v2(date,uuid,text,text,boolean,text,integer,integer) TO authenticated;
GRANT cbt_admin_lite_api TO CURRENT_USER WITH SET TRUE, INHERIT FALSE GRANTED BY CURRENT_USER;
GRANT CREATE ON SCHEMA public TO cbt_admin_lite_api;
ALTER FUNCTION public.admin_reservation_board_v2(date,uuid,text,text,boolean,text,integer,integer)
  OWNER TO cbt_admin_lite_api;
REVOKE CREATE ON SCHEMA public FROM cbt_admin_lite_api;
REVOKE cbt_admin_lite_api FROM CURRENT_USER GRANTED BY CURRENT_USER;

COMMIT;
