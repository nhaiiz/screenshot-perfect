-- REVIEW CANDIDATE: not executed or DB-validated. Fictional staging data only.
-- Requires the COMPLETE reviewed baseline (including pending constraints/ACLs).
-- Operator must verify actual project/DB identity independently. The session
-- acknowledgement below is NOT proof of target identity or authorization.
-- Intended one-shot on empty application tables; never delete/upsert real rows.
-- Current schema has no customer user identity: customers represented by fictional
-- contact labels only. No Auth users, passwords, owner/staff memberships invented.
BEGIN;
DO $seed$
DECLARE
  store_a uuid := '10000000-0000-4000-8000-000000000001';
  store_b uuid := '10000000-0000-4000-8000-000000000002';
  bag_a uuid := '20000000-0000-4000-8000-000000000001';
  bag_b uuid := '20000000-0000-4000-8000-000000000002';
  bag_future uuid := '20000000-0000-4000-8000-000000000003';
  bag_closed uuid := '20000000-0000-4000-8000-000000000004';
  bag_previous uuid := '20000000-0000-4000-8000-000000000005';
  scenario text;
  n integer := 0;
  anchor timestamptz := transaction_timestamp();
  active_day date := CURRENT_DATE;
BEGIN
  IF current_setting('cbt.staging_seed_approved', true) IS DISTINCT FROM 'yes' THEN
    RAISE EXCEPTION 'Separate operator approval and same-session seed acknowledgement required';
  END IF;
  IF EXISTS (SELECT 1 FROM public.stores)
     OR EXISTS (SELECT 1 FROM public.rescue_bags)
     OR EXISTS (SELECT 1 FROM public.orders)
     OR EXISTS (SELECT 1 FROM public.bag_requests) THEN
    RAISE EXCEPTION 'Seed requires empty application tables; refusing overwrite';
  END IF;

  INSERT INTO public.stores (id,slug,name,category,address,staff_pin,bank_info)
  VALUES
    (store_a,'synthetic-store-a','FICTIONAL TEST STORE A','bakery','FICTIONAL ADDRESS A - NOT DELIVERABLE',
     lpad(((('x'||substr(replace(gen_random_uuid()::text,'-',''),1,7))::bit(28)::int % 9000)+1000)::text,4,'0'),''),
    (store_b,'synthetic-store-b','FICTIONAL TEST STORE B','rice','FICTIONAL ADDRESS B - NOT DELIVERABLE',
     lpad(((('x'||substr(replace(gen_random_uuid()::text,'-',''),1,7))::bit(28)::int % 9000)+1000)::text,4,'0'),'');

  INSERT INTO public.rescue_bags
    (id,store_id,title,original_price,min_value,rescue_price,stock,opens_at,closes_at,active_date)
  VALUES
    (bag_a,store_a,'SYNTHETIC one left',120000,120000,40000,1,anchor-interval '1 hour',anchor+interval '2 hours',active_day),
    (bag_b,store_b,'SYNTHETIC sold out',90000,90000,30000,0,anchor-interval '1 hour',anchor+interval '2 hours',active_day),
    (bag_future,store_a,'SYNTHETIC not open',120000,120000,40000,3,anchor+interval '1 hour',anchor+interval '3 hours',active_day),
    (bag_closed,store_b,'SYNTHETIC closed',90000,90000,30000,3,anchor-interval '3 hours',anchor-interval '1 hour',active_day),
    (bag_previous,store_a,'SYNTHETIC previous day',120000,120000,40000,3,anchor-interval '1 day',anchor-interval '20 hours',active_day-1);

  FOREACH scenario IN ARRAY ARRAY['hold-active','hold-expired','pending','paid','delivered','cancelled'] LOOP
    n := n + 1;
    INSERT INTO public.orders
      (id,pickup_code,ref_code,bag_id,store_id,customer_phone,qty,gross_amount,
       merchant_payable,net_revenue,status,hold_until,settled,created_at)
    VALUES
      (('30000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,
       upper(substr(replace(gen_random_uuid()::text,'-',''),1,4)),
       'SYNTHETIC-'||scenario,
       CASE WHEN n%2=1 THEN bag_a ELSE bag_b END,
       CASE WHEN n%2=1 THEN store_a ELSE store_b END,
       CASE WHEN n%2=1 THEN 'FICTIONAL-CUSTOMER-A-NOT-A-PHONE' ELSE 'FICTIONAL-CUSTOMER-B-NOT-A-PHONE' END,
       1,CASE WHEN n%2=1 THEN 40000 ELSE 30000 END,
       CASE WHEN n%2=1 THEN 30000 ELSE 22500 END,
       CASE WHEN n%2=1 THEN 10000 ELSE 7500 END,
       CASE WHEN scenario LIKE 'hold-%' THEN 'hold' ELSE scenario END,
       CASE WHEN scenario='hold-active' THEN anchor+interval '5 minutes'
            WHEN scenario='hold-expired' THEN anchor-interval '1 minute' ELSE NULL END,
       false,anchor);
  END LOOP;

  n := 0;
  FOREACH scenario IN ARRAY ARRAY['pending','approved','rejected'] LOOP
    n := n+1;
    INSERT INTO public.bag_requests
      (id,store_id,title,min_value,rescue_price,qty,status,reject_reason)
    VALUES (('40000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,
      store_a,'SYNTHETIC request '||scenario,120000,40000,2,scenario,
      CASE WHEN scenario='rejected' THEN 'SYNTHETIC test rejection' ELSE NULL END);
  END LOOP;
END
$seed$;
COMMIT;
