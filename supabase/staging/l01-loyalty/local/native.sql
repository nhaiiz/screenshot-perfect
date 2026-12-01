BEGIN;
-- Disposable PostgreSQL only. Load PR01–PR05.4, Partner Publication and loyalty.sql first.
\set a '61000000-0000-4000-8000-000000000001'
\set b '61000000-0000-4000-8000-000000000002'
\set admin '61000000-0000-4000-8000-000000000003'
\set c '61000000-0000-4000-8000-000000000004'
\set d '61000000-0000-4000-8000-000000000005'
\set campaign '61100000-0000-4000-8000-000000000001'
\set price_cap '61200000-0000-4000-8000-000000000001'
\set expensive '61200000-0000-4000-8000-000000000002'
\set no_stock '61200000-0000-4000-8000-000000000003'

CREATE FUNCTION pg_temp.check(label text, passed boolean) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  IF passed IS DISTINCT FROM true THEN RAISE EXCEPTION 'Failed: %',label; END IF;
  RETURN 'ok ' || label;
END;
$$;
CREATE FUNCTION pg_temp.denied(command text, expected text) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE command;
  RETURN false;
EXCEPTION WHEN OTHERS THEN
  IF SQLSTATE<>expected AND SQLERRM<>expected THEN RAISE; END IF;
  RETURN true;
END;
$$;
CREATE FUNCTION pg_temp.claim(subject uuid, method text) RETURNS text LANGUAGE sql AS $$
  SELECT jsonb_build_object('sub',subject,'role','authenticated','is_anonymous',false,
    'email','loyalty-fixture@example.test','cbt_email_verified',true,
    'cbt_customer_otp',method='otp','amr',jsonb_build_array(jsonb_build_object('method',method)))::text;
$$;
CREATE FUNCTION pg_temp.ticket(n integer) RETURNS uuid LANGUAGE sql AS $$
  SELECT ('61300000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid;
$$;
SELECT pg_temp.claim(:'a','otp') AS a_claim, pg_temp.claim(:'b','otp') AS b_claim,
       pg_temp.claim(:'c','otp') AS c_claim, pg_temp.claim(:'d','otp') AS d_claim,
       pg_temp.claim(:'admin','password') AS admin_claim \gset

INSERT INTO auth.users(id,email_confirmed_at) VALUES (:'a',now()),(:'b',now()),(:'c',now()),(:'d',now()),(:'admin',now());
SET ROLE cbt_authz_operator;
INSERT INTO cbt_authz.user_capabilities(user_id,capability,granted_by) VALUES (:'admin','admin.operations',:'admin');
RESET ROLE;
UPDATE public.stores SET publication_state='ACTIVE'
 WHERE id IN ('10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002');
INSERT INTO public.rescue_bags(id,store_id,title,original_price,min_value,rescue_price,stock)
VALUES (:'price_cap','10000000-0000-4000-8000-000000000001','Cap',80000,80000,39000,10),
       (:'expensive','10000000-0000-4000-8000-000000000002','Above cap',80000,80000,39001,10),
       (:'no_stock','10000000-0000-4000-8000-000000000002','Sold out',80000,80000,39000,0);
INSERT INTO cbt_reservation.bag_schedules
 (bag_id,published_at,published_by,pickup_starts_at,pickup_ends_at,intake_changed_at,intake_changed_by)
SELECT id,now()-interval '4 hours',:'admin',now()+interval '2 hours',now()+interval '3 hours',now(),:'admin'
FROM public.rescue_bags WHERE id IN (:'price_cap',:'expensive',:'no_stock');
INSERT INTO cbt_reservation.reservations
 (id,customer_id,bag_id,store_id,idempotency_key,quantity,unit_price_vnd,bag_title,store_name,
  customer_display_name,pickup_address,pickup_starts_at,pickup_ends_at,created_at)
SELECT pg_temp.ticket(n),customer,bag,b.store_id,gen_random_uuid(),quantity,30000,'Bag','Store','Synthetic','Address',
 now()-interval '30 minutes',now()-interval '15 minutes',now()-make_interval(hours=>age)
FROM (VALUES
 (1,:'a'::uuid,:'price_cap'::uuid,1,1),(2,:'a',:'expensive',2,1),(3,:'a',:'price_cap',1,1),
 (4,:'b',:'price_cap',3,1),(5,:'c',:'price_cap',1,3),(6,:'c',:'price_cap',2,1),
 (7,:'c',:'price_cap',1,1),(8,:'d',:'price_cap',1,1),(9,:'d',:'expensive',1,1),
 (10,:'c',:'price_cap',1,1),(11,:'b',:'price_cap',2,1),(12,:'d',:'price_cap',1,1)
) f(n,customer,bag,quantity,age) JOIN public.rescue_bags b ON b.id=bag;

INSERT INTO cbt_loyalty.campaigns(id,starts_at) VALUES (:'campaign',now()-interval '2 hours');
SET SESSION AUTHORIZATION authenticator;
SET ROLE anon;
SELECT pg_temp.check('anon has no loyalty RPC',pg_temp.denied('SELECT public.get_my_loyalty_v1()','42501'));
SET ROLE authenticated;
SET request.jwt.claims TO :'a_claim';
SELECT public.upsert_my_customer_profile_v1('Fixture A','+84912345678') AS profile \gset
SET request.jwt.claims TO :'b_claim';
SELECT public.upsert_my_customer_profile_v1('Fixture B','+84912345678') AS profile \gset
SET request.jwt.claims TO :'c_claim';
SELECT public.upsert_my_customer_profile_v1('Fixture C','+84912345678') AS profile \gset
SET request.jwt.claims TO :'d_claim';
SELECT public.upsert_my_customer_profile_v1('Fixture D','+84912345678') AS profile \gset
SELECT pg_temp.check('campaign disabled by default',public.get_my_loyalty_v1() @> '{"state":"inactive","stamps":0}');
SELECT pg_temp.check('authenticated has no direct table or redeem grant',
 pg_temp.denied('UPDATE cbt_loyalty.cards SET stamps=3','42501')
 AND pg_temp.denied('SELECT cbt_loyalty.hold_reward(NULL,NULL,NULL)','42501'));
SET request.jwt.claims TO :'admin_claim';
SELECT pg_temp.check('admin has no loyalty read',pg_temp.denied('SELECT public.get_my_loyalty_v1()','42501'));
CREATE FUNCTION pg_temp.reconcile(n integer, kind text, state text, amount integer, revision integer DEFAULT 0)
RETURNS jsonb LANGUAGE sql AS $$
 SELECT public.admin_reconcile_v1(pg_temp.ticket(n),kind,state,amount,'manual','Synthetic evidence',revision,
  md5(n::text || kind || revision::text)::uuid)
$$;
SELECT pg_temp.reconcile(10,'pickup','confirmed',NULL) AS r \gset
SELECT pg_temp.reconcile(10,'payment','reconciled',30000) AS r \gset
RESET SESSION AUTHORIZATION;
SELECT pg_temp.check('disabled campaign creates no ledger',NOT EXISTS(SELECT FROM cbt_loyalty.ledger));
UPDATE cbt_loyalty.campaigns SET enabled=true WHERE id=:'campaign';
SET SESSION AUTHORIZATION authenticator;
SET ROLE authenticated;
SET request.jwt.claims TO :'a_claim';
SELECT pg_temp.check('active campaign starts at zero',public.get_my_loyalty_v1() @> '{"cycle":1,"stamps":0,"reward":null}');
SET request.jwt.claims TO :'admin_claim';
SELECT pg_temp.reconcile(1,'pickup','confirmed',NULL) AS r \gset
SET request.jwt.claims TO :'a_claim';
SELECT pg_temp.check('pickup alone does not earn',public.get_my_loyalty_v1()->>'stamps'='0');
SET request.jwt.claims TO :'admin_claim';
SELECT pg_temp.reconcile(1,'payment','reconciled',30000) AS r \gset
SELECT pg_temp.check('payment replay does not append',pg_temp.reconcile(1,'payment','reconciled',30000) @> '{"replayed":true}');
SELECT pg_temp.reconcile(5,'pickup','confirmed',NULL) AS r \gset
SELECT pg_temp.reconcile(5,'payment','reconciled',30000) AS r \gset
SELECT pg_temp.reconcile(6,'pickup','confirmed',NULL) AS r \gset
SELECT pg_temp.reconcile(6,'payment','reconciled',60000) AS r \gset
SELECT pg_temp.reconcile(7,'pickup','confirmed',NULL) AS r \gset
SELECT pg_temp.reconcile(7,'payment','reconciled',10000) AS r \gset
SET request.jwt.claims TO :'a_claim';
SELECT pg_temp.check('exactly one stamp for full paid pickup',public.get_my_loyalty_v1()->>'stamps'='1');
SET request.jwt.claims TO :'b_claim';
SELECT pg_temp.check('another account cannot see first card',public.get_my_loyalty_v1()->>'stamps'='0');
RESET SESSION AUTHORIZATION;
SELECT pg_temp.check('activation, quantity and collection ambiguity require review',
  (SELECT count(*)=3 FROM cbt_loyalty.ledger WHERE outcome='review_required'
   AND reason IN ('activation_boundary','collected_quantity_unverified','collection_mismatch')));
UPDATE cbt_loyalty.campaigns SET whole_reservation_pickup=true WHERE id=:'campaign';

SET SESSION AUTHORIZATION authenticator;
SET ROLE authenticated;
SET request.jwt.claims TO :'admin_claim';
SELECT pg_temp.reconcile(2,'payment','reconciled',60000) AS r \gset
SET request.jwt.claims TO :'a_claim';
SELECT pg_temp.check('payment alone does not earn',public.get_my_loyalty_v1()->>'stamps'='1');
SET request.jwt.claims TO :'admin_claim';
SELECT pg_temp.reconcile(2,'pickup','confirmed',NULL) AS r \gset
SELECT pg_temp.reconcile(3,'pickup','confirmed',NULL) AS r \gset
SELECT pg_temp.reconcile(3,'payment','reconciled',30000) AS r \gset
SELECT pg_temp.reconcile(4,'payment','reconciled',90000) AS r \gset
SELECT pg_temp.reconcile(4,'pickup','confirmed',NULL) AS r \gset
SELECT pg_temp.reconcile(1,'payment','pending',NULL,1) AS r \gset
RESET SESSION AUTHORIZATION;
SELECT pg_temp.check('cross-store two-bag award completes exactly once, full card earns no more',
 (SELECT sum(stamps)=3 FROM cbt_loyalty.ledger WHERE reservation_id IN (pg_temp.ticket(1),pg_temp.ticket(2),pg_temp.ticket(3)))
 AND (SELECT count(*)=1 FROM cbt_loyalty.rewards r JOIN cbt_loyalty.cards c ON c.id=r.card_id WHERE c.customer_id=:'a'));
SELECT pg_temp.check('three bags in one reservation and no silent reversal',
 (SELECT stamps FROM cbt_loyalty.cards WHERE customer_id=:'b')=3
 AND EXISTS(SELECT FROM cbt_loyalty.ledger WHERE reservation_id=pg_temp.ticket(1) AND reason='post_award_revision')
 AND (SELECT count(*) FROM cbt_admin_lite.reconciliation_history WHERE reservation_id=pg_temp.ticket(1))=3);
SELECT id AS a_card FROM cbt_loyalty.cards WHERE customer_id=:'a' \gset
SELECT id AS b_card FROM cbt_loyalty.cards WHERE customer_id=:'b' \gset
CREATE FUNCTION pg_temp.hold(card uuid,bag uuid,key uuid) RETURNS jsonb LANGUAGE sql SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$ SELECT cbt_loyalty.hold_reward(card,bag,key) $$;
SET SESSION AUTHORIZATION authenticator;
SET ROLE authenticated;
SET request.jwt.claims TO :'a_claim';
SELECT pg_temp.check('redemption gated independently',
 pg_temp.denied(format('SELECT pg_temp.hold(%L,%L,gen_random_uuid())',:'a_card',:'price_cap'),'REDEMPTION_DISABLED'));
RESET SESSION AUTHORIZATION;
UPDATE cbt_loyalty.campaigns SET redemption_ready=true WHERE id=:'campaign';
SET SESSION AUTHORIZATION authenticator;
SET ROLE authenticated;
SELECT pg_temp.check('reward ID tampering rejected',
 pg_temp.denied(format('SELECT pg_temp.hold(%L,%L,gen_random_uuid())',:'b_card',:'price_cap'),'REWARD_UNAVAILABLE'));
SELECT pg_temp.check('bad price and zero stock rejected',
 pg_temp.denied(format('SELECT pg_temp.hold(%L,%L,gen_random_uuid())',:'a_card',:'expensive'),'REWARD_PRICE_INELIGIBLE')
 AND pg_temp.denied(format('SELECT pg_temp.hold(%L,%L,gen_random_uuid())',:'a_card',:'no_stock'),'STOCK_UNAVAILABLE'));
SELECT gen_random_uuid() AS key \gset
SELECT pg_temp.hold(:'a_card',:'price_cap',:'key')->'reservation'->>'id' AS held \gset
SELECT pg_temp.check('39000 accepted and replay returns original',
 pg_temp.hold(:'a_card',:'price_cap',:'key')->>'replayed'='true');
SELECT pg_temp.check('hold does not open new card',public.get_my_loyalty_v1() @> '{"cycle":1,"stamps":3,"reward":{"state":"held"}}');
RESET SESSION AUTHORIZATION;
SELECT pg_temp.check('one stock decrement and rejected price rolled back',
 (SELECT stock FROM public.rescue_bags WHERE id=:'price_cap')=9
 AND (SELECT stock FROM public.rescue_bags WHERE id=:'expensive')=10
 AND (SELECT (listed_price_vnd,reward_discount_vnd,customer_payable_vnd)=(39000,39000,0)
      FROM cbt_loyalty.redemptions WHERE reservation_id=:'held'));
SET SESSION AUTHORIZATION authenticator;
SET ROLE authenticated;
SELECT public.cancel_reservation_v1(:'held') AS r \gset
SELECT public.cancel_reservation_v1(:'held') AS r \gset
SELECT pg_temp.check('valid cancellation restores entitlement',public.get_my_loyalty_v1() @> '{"cycle":1,"reward":{"state":"available"}}');
RESET SESSION AUTHORIZATION;
SELECT pg_temp.check('cancellation restores stock once',(SELECT stock FROM public.rescue_bags WHERE id=:'price_cap')=10);

SET SESSION AUTHORIZATION authenticator;
SET ROLE authenticated;
SELECT public.create_reservation_v1(:'price_cap',3,gen_random_uuid())->'reservation'->>'id' AS paid_booking \gset
SELECT pg_temp.check('reward hold shares daily quota',
 pg_temp.denied(format('SELECT pg_temp.hold(%L,%L,gen_random_uuid())',:'a_card',:'price_cap'),'DAILY_QUOTA_EXCEEDED'));
SELECT public.cancel_reservation_v1(:'paid_booking') AS r \gset
SELECT pg_temp.hold(:'a_card',:'price_cap',gen_random_uuid())->'reservation'->>'id' AS reward_ticket \gset
RESET SESSION AUTHORIZATION;
-- Advance only the synthetic reservation window in this disposable DB.
UPDATE cbt_reservation.reservations SET pickup_starts_at=now()-interval '5 minutes', pickup_ends_at=now()+interval '30 minutes'
 WHERE id=:'reward_ticket';
SET SESSION AUTHORIZATION authenticator;
SET ROLE authenticated;
SET request.jwt.claims TO :'admin_claim';
SELECT public.admin_reconcile_v1(:'reward_ticket','pickup','confirmed',NULL,'manual','Fixture',0,gen_random_uuid()) AS r \gset
SELECT public.admin_reconcile_v1(:'reward_ticket','payment','reconciled',0,'manual','Fixture',0,gen_random_uuid()) AS r \gset
SET request.jwt.claims TO :'a_claim';
SELECT pg_temp.check('official reward pickup starts a new zero-stamp card',
 public.get_my_loyalty_v1() @> '{"cycle":2,"stamps":0,"reward":null}');
RESET SESSION AUTHORIZATION;
SELECT pg_temp.check('reward never earns and financial entries are append-only',
 NOT EXISTS(SELECT FROM cbt_loyalty.ledger WHERE reservation_id=:'reward_ticket' AND outcome='earned')
 AND NOT has_table_privilege('cbt_loyalty_engine','cbt_loyalty.ledger','UPDATE')
 AND NOT has_table_privilege('cbt_loyalty_engine','cbt_loyalty.ledger','DELETE'));

COMMIT;
