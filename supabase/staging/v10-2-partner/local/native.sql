-- Run only in the disposable PR05.2/PR05.3/PR05.4 fixture database.
BEGIN;
CREATE FUNCTION pg_temp.check_partner(label text, result boolean) RETURNS text
LANGUAGE plpgsql AS $$
BEGIN
  IF result IS DISTINCT FROM true THEN RAISE EXCEPTION 'Failed: %', label; END IF;
  RETURN 'ok ' || label;
END;
$$;
CREATE FUNCTION pg_temp.reject_partner(command text, expected text) RETURNS boolean
LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE command;
  RETURN false;
EXCEPTION WHEN OTHERS THEN
  IF SQLSTATE <> expected AND SQLERRM <> expected THEN RAISE; END IF;
  RETURN true;
END;
$$;
SELECT pg_temp.check_partner('01 legacy stores default DRAFT and both public catalog views hide fixtures',
  NOT EXISTS(SELECT 1 FROM public.stores WHERE publication_state<>'DRAFT')
  AND NOT EXISTS(SELECT 1 FROM public.catalog_stores)
  AND NOT EXISTS(SELECT 1 FROM public.catalog_rescue_bags)
  AND NOT EXISTS(SELECT 1 FROM public.catalog_reservation_bags_v1)
  AND NOT has_function_privilege('anon','public.admin_list_partner_catalog_v1(text,uuid,integer,integer)','EXECUTE')
  AND NOT has_table_privilege('authenticated','cbt_admin_lite.partner_publication_history','UPDATE'));
SELECT idempotency_key AS prior_key, pickup_day AS metric_day FROM cbt_reservation.reservations
  WHERE id='e3100000-0000-4000-8000-000000000001' \gset

SET SESSION AUTHORIZATION authenticator;
SET ROLE authenticated;
SET request.jwt.claims = '{"sub":"e2000000-0000-4000-8000-000000000001","role":"authenticated","is_anonymous":false,"email":"fixture@example.test","cbt_customer_otp":true,"cbt_email_verified":true,"amr":[{"method":"otp"}]}';
SELECT pg_temp.check_partner('02 CUSTOMER denied publication and private catalog',
  pg_temp.reject_partner($cmd$SELECT public.admin_list_partner_catalog_v1('stores',NULL,20,0)$cmd$,'42501')
  AND pg_temp.reject_partner($cmd$SELECT public.admin_set_partner_publication_v1('10000000-0000-4000-8000-000000000001','DRAFT','ACTIVE','Verified')$cmd$,'42501'));
SET request.jwt.claims = '{"sub":"e2000000-0000-4000-8000-000000000003","role":"authenticated","is_anonymous":false,"email":"fixture@example.test","cbt_customer_otp":false,"cbt_email_verified":true,"amr":[{"method":"password"}]}';
SELECT public.admin_list_partner_catalog_v1('stores','10000000-0000-4000-8000-000000000001',20,0) AS stores \gset
SELECT public.admin_list_partner_catalog_v1('bags','10000000-0000-4000-8000-000000000001',50,0) AS bags \gset
SELECT pg_temp.check_partner('03 ADMIN sees draft stores and unscheduled bags without private merchant fields',
  :'stores'::jsonb->0->>'publicationState'='DRAFT' AND NOT ((:'stores'::jsonb->0) ? 'staff_pin')
  AND EXISTS (SELECT 1 FROM jsonb_array_elements(:'bags'::jsonb) x WHERE x->>'availability'='not_scheduled'));
SELECT public.admin_set_partner_publication_v1('10000000-0000-4000-8000-000000000001','DRAFT','ACTIVE','Approved fixture') AS activated \gset
SELECT pg_temp.check_partner('04 ACTIVE store and published bag visible, unpublished bag hidden',
  :'activated'::jsonb->>'publicationState'='ACTIVE'
  AND EXISTS(SELECT 1 FROM public.catalog_stores WHERE id='10000000-0000-4000-8000-000000000001')
  AND EXISTS(SELECT 1 FROM public.catalog_rescue_bags WHERE id='e2100000-0000-4000-8000-000000000001')
  AND NOT EXISTS(SELECT 1 FROM public.catalog_rescue_bags WHERE id='20000000-0000-4000-8000-000000000001'));
SELECT pg_temp.check_partner('05 stale transition cannot overwrite active state',
  pg_temp.reject_partner($cmd$SELECT public.admin_set_partner_publication_v1('10000000-0000-4000-8000-000000000001','DRAFT','ACTIVE','Stale')$cmd$,'PARTNER_PUBLICATION_CONFLICT'));
SELECT public.admin_set_partner_publication_v1('10000000-0000-4000-8000-000000000001','ACTIVE','INACTIVE','Close fixture') AS deactivated \gset
SELECT pg_temp.check_partner('06 deactivation hides the store and every bag in public views',
  :'deactivated'::jsonb->>'publicationState'='INACTIVE'
  AND NOT EXISTS(SELECT 1 FROM public.catalog_stores)
  AND NOT EXISTS(SELECT 1 FROM public.catalog_rescue_bags));
SELECT public.admin_reservation_board_v2(:'metric_day','10000000-0000-4000-8000-000000000001',NULL,NULL,false,NULL,1,0)->'summary' AS first_page \gset
SELECT public.admin_reservation_board_v2(:'metric_day','10000000-0000-4000-8000-000000000001',NULL,NULL,false,NULL,1,50)->'summary' AS later_page \gset
SET request.jwt.claims = '{"sub":"e2000000-0000-4000-8000-000000000001","role":"authenticated","is_anonymous":false,"email":"fixture@example.test","cbt_customer_otp":true,"cbt_email_verified":true,"amr":[{"method":"otp"}]}';
SELECT pg_temp.check_partner('07 existing reservation replays after deactivation',
  public.create_reservation_v1('e2100000-0000-4000-8000-000000000001',1,:'prior_key')->>'replayed'='true');
RESET SESSION AUTHORIZATION;
SELECT pg_temp.check_partner('08 metrics respect status and do not depend on pagination',
  :'first_page'::jsonb=:'later_page'::jsonb AND
  (SELECT count(*) FILTER (WHERE reservation_status='expired')=(:'first_page'::jsonb->>'expiredReservations')::int
     AND count(*) FILTER (WHERE reservation_status='confirmed')=(:'first_page'::jsonb->>'confirmedReservations')::int
     AND count(*) FILTER (WHERE reservation_status='cancelled')=(:'first_page'::jsonb->>'cancelledReservations')::int
   FROM cbt_admin_lite.board WHERE store_id='10000000-0000-4000-8000-000000000001' AND pickup_day=:'metric_day'));
SELECT pg_temp.check_partner('09 audit records exactly the two accepted transitions',
  (SELECT count(*)=2 AND count(*) FILTER (WHERE previous_state='DRAFT' AND state='ACTIVE')=1
     AND count(*) FILTER (WHERE previous_state='ACTIVE' AND state='INACTIVE')=1
   FROM cbt_admin_lite.partner_publication_history WHERE store_id='10000000-0000-4000-8000-000000000001'));
SELECT $cmd$INSERT INTO cbt_reservation.reservations
    (customer_id,bag_id,store_id,idempotency_key,quantity,unit_price_vnd,bag_title,store_name,
     customer_display_name,pickup_address,pickup_starts_at,pickup_ends_at,created_at)
    SELECT customer_id,bag_id,store_id,gen_random_uuid(),quantity,unit_price_vnd,bag_title,store_name,
     customer_display_name,pickup_address,pickup_starts_at,pickup_ends_at,created_at
    FROM cbt_reservation.reservations WHERE id='e3100000-0000-4000-8000-000000000001'$cmd$ AS insert_statement \gset
SELECT pg_temp.check_partner('10 insert trigger denies an inactive store independently of the catalog',
  pg_temp.reject_partner(:'insert_statement','BAG_UNAVAILABLE'));
UPDATE public.stores SET publication_state='ACTIVE' WHERE id='10000000-0000-4000-8000-000000000001';
UPDATE cbt_reservation.bag_schedules SET intake_state='closed' WHERE bag_id='e2100000-0000-4000-8000-000000000001';
SELECT pg_temp.check_partner('11 insert gate rechecks bag intake after obtaining the store lock',
  pg_temp.reject_partner(:'insert_statement','INTAKE_UNAVAILABLE'));
ROLLBACK;
