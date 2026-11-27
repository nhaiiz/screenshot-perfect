-- Run only on a disposable PostgreSQL database after the PR05.3 native suite.
BEGIN;
CREATE FUNCTION pg_temp.d3_check(label text, result boolean) RETURNS text
LANGUAGE plpgsql AS $$
BEGIN
  IF result IS DISTINCT FROM true THEN RAISE EXCEPTION 'Failed: %', label; END IF;
  RETURN 'ok ' || label;
END;
$$;

SELECT count(*) AS reports_before FROM cbt_pickup.reports \gset
SELECT version AS active_pin FROM cbt_pickup.store_pins
  WHERE store_id='10000000-0000-4000-8000-000000000001' \gset

-- Keep the catalog and bag schedule intact. Add only local reservation snapshots.
INSERT INTO cbt_reservation.reservations
  (id, customer_id, bag_id, store_id, idempotency_key, quantity, unit_price_vnd,
   bag_title, store_name, customer_display_name, pickup_address, qr_nonce,
   pickup_starts_at, pickup_ends_at, created_at)
SELECT ('e3100000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid,
  r.customer_id, r.bag_id, r.store_id, gen_random_uuid(), r.quantity, r.unit_price_vnd,
  r.bag_title,r.store_name,r.customer_display_name,r.pickup_address,
  ('e3200000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid,
  statement_timestamp() + make_interval(mins => starts),
  statement_timestamp() + make_interval(mins => ends), r.created_at
FROM cbt_reservation.reservations r
CROSS JOIN (VALUES (8,0,20), (9,-40,-29), (10,-60,-30)) fixture(n,starts,ends)
WHERE r.id='e3100000-0000-4000-8000-000000000001';

SELECT pg_temp.d3_check('01 owner and execution are limited to the approved roles',
  NOT has_function_privilege('anon','public.pickup_verification_v2(uuid)','EXECUTE')
  AND NOT has_function_privilege('authenticated','public.pickup_verification_v2(uuid)','EXECUTE')
  AND NOT has_function_privilege('authenticator','public.pickup_verification_v2(uuid)','EXECUTE')
  AND has_function_privilege('service_role','public.pickup_verification_v2(uuid)','EXECUTE')
  AND NOT has_function_privilege('service_role','public.pickup_verification_v2(uuid)','EXECUTE WITH GRANT OPTION')
  AND NOT has_schema_privilege('cbt_pickup_api','public','CREATE')
  AND EXISTS (SELECT FROM pg_proc WHERE oid='public.pickup_verification_v2(uuid)'::regprocedure
    AND prosecdef AND proowner='cbt_pickup_api'::regrole AND 'row_security=on'=ANY(proconfig)
    AND 'search_path=pg_catalog, pg_temp'=ANY(proconfig)));

SET ROLE service_role;
SELECT public.pickup_verification_v2('e3200000-0000-4000-8000-000000000003') AS early \gset
SELECT public.pickup_verification_v2('e3200000-0000-4000-8000-000000000008') AS eligible \gset
SELECT public.pickup_verification_v2('e3200000-0000-4000-8000-000000000009') AS supplemental \gset
SELECT public.pickup_verification_v2('e3200000-0000-4000-8000-000000000010') AS expired \gset
SELECT pg_temp.d3_check('02 early verification has no usable proof and v1 is unchanged',
  :'early'::jsonb->>'status'='verified_early'
  AND :'early'::jsonb->'proofExpiresAt'='null'
  AND (:'early'::jsonb->>'verifiedAt')::timestamptz < (:'early'::jsonb->>'pickupStartsAt')::timestamptz
  AND public.pickup_verification_v1('e3200000-0000-4000-8000-000000000003')='{"status":"invalid"}');
SELECT pg_temp.d3_check('03 report RPC still refuses early and expired tickets',
  public.report_store_pickup_v1('e3100000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000001',
    :'active_pin',clock_timestamp()+interval '1 minute',gen_random_uuid())='{"status":"invalid"}'
  AND public.report_store_pickup_v1('e3100000-0000-4000-8000-000000000010','10000000-0000-4000-8000-000000000001',
    :'active_pin',clock_timestamp()+interval '1 minute',gen_random_uuid())='{"status":"invalid"}');
SELECT pg_temp.d3_check('04 pickup and supplemental use server time and bounded proof expiry',
  :'eligible'::jsonb->>'status'='eligible' AND :'supplemental'::jsonb->>'status'='supplemental'
  AND (:'eligible'::jsonb->>'proofExpiresAt')::timestamptz <=
      (:'eligible'::jsonb->>'verifiedAt')::timestamptz + interval '5 minutes'
  AND (:'eligible'::jsonb->>'proofExpiresAt')::timestamptz <= (:'eligible'::jsonb->>'pinExpiresAt')::timestamptz
  AND (:'supplemental'::jsonb->>'proofExpiresAt')::timestamptz = (:'supplemental'::jsonb->>'reportingDeadline')::timestamptz);
SELECT pg_temp.d3_check('05 deadline is exclusive and late verification carries no proof',
  :'expired'::jsonb->>'status'='reporting_expired' AND :'expired'::jsonb->'proofExpiresAt'='null'
  AND (:'expired'::jsonb->>'reportingDeadline')::timestamptz =
      (:'expired'::jsonb->>'pickupEndsAt')::timestamptz + interval '30 minutes');
SELECT public.pickup_verification_v2('e3200000-0000-4000-8000-000000000001') AS reported \gset
SELECT pg_temp.d3_check('06 existing reports are visible without new proof',
  :'reported'::jsonb->>'status'='already_reported'
  AND :'reported'::jsonb->'proofExpiresAt'='null' AND :'reported'::jsonb->>'reportedAt' IS NOT NULL);
SELECT pg_temp.d3_check('07 unknown and cancelled tickets remain indistinguishable',
  public.pickup_verification_v2(gen_random_uuid())='{"status":"invalid"}'
  AND public.pickup_verification_v2('e3200000-0000-4000-8000-000000000005')='{"status":"invalid"}');
SELECT bool_and(public.pickup_verification_v2('e3200000-0000-4000-8000-000000000003')->>'status'='verified_early')
  AS remaining_early_attempts FROM generate_series(1,4) \gset
SELECT pg_temp.d3_check('08 early verification consumes the existing durable attempt limit',
  :'remaining_early_attempts'::boolean AND
  public.pickup_verification_v2('e3200000-0000-4000-8000-000000000003')='{"status":"rate_limited"}');
RESET ROLE;

UPDATE cbt_pickup.store_pins SET revoked_at=clock_timestamp()
  WHERE store_id='10000000-0000-4000-8000-000000000001';
SET ROLE service_role;
SELECT pg_temp.d3_check('09 revoked PIN denies v2 even for otherwise valid early tickets',
  public.pickup_verification_v2('e3200000-0000-4000-8000-000000000003')='{"status":"invalid"}');
RESET ROLE;
SELECT pg_temp.d3_check('10 verification does not create or reconcile reports',
  (SELECT count(*)=:'reports_before'::int FROM cbt_pickup.reports));
ROLLBACK;
