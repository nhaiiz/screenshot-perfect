-- Run after native.sql and concurrency.ts on the isolated PostgreSQL fixture.
BEGIN;
DO $$
BEGIN
  IF current_setting('data_directory') !~ '[/\\]\.l01-pg[^/\\]*$'
     OR NOT EXISTS (SELECT FROM cbt_loyalty.ordinary_settlement_terms WHERE agreement_ref='synthetic-agreement-v1')
  THEN RAISE EXCEPTION 'Isolated L01 test fixture required'; END IF;
END;
$$;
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
\set b '61000000-0000-4000-8000-000000000002'
\set d '61000000-0000-4000-8000-000000000005'
\set admin '61000000-0000-4000-8000-000000000003'
\set bag '61200000-0000-4000-8000-000000000001'
SELECT jsonb_build_object('sub',:'admin','role','authenticated','is_anonymous',false,
    'amr','[{"method":"password"}]'::jsonb)::text AS admin_claim,
  jsonb_build_object('sub',:'d','role','authenticated','is_anonymous',false,
    'email','loyalty-edges@example.test','cbt_customer_otp',true,'cbt_email_verified',true,
    'amr','[{"method":"otp"}]'::jsonb)::text AS d_claim,gen_random_uuid() AS key \gset
SELECT d.reservation_id AS held FROM cbt_loyalty.redemptions d JOIN cbt_loyalty.cards c ON c.id=d.card_id
  WHERE c.customer_id=:'b' AND d.released_at IS NULL \gset
SELECT id AS d_card FROM cbt_loyalty.cards WHERE customer_id=:'d' \gset
UPDATE cbt_reservation.reservations SET pickup_starts_at=now()-interval '15 minutes',pickup_ends_at=now()+interval '1 hour'
 WHERE id=:'held';
SET SESSION AUTHORIZATION authenticator;
SET ROLE authenticated;
SET request.jwt.claims TO :'admin_claim';
SELECT pg_temp.check('positive customer collection for a reward is rejected',
 pg_temp.denied(format('SELECT public.admin_reconcile_v1(%L,''payment'',''reconciled'',1,''manual'',''Invalid test'',0,gen_random_uuid())',:'held'),
 'REWARD_PAYMENT_MUST_BE_ZERO'));
SELECT pg_temp.check('no show cannot be asserted until the reporting window ends',
 pg_temp.denied(format('SELECT public.admin_confirm_reward_no_show_v1(%L,0,''Premature test'')',:'held'),'RECONCILIATION_UNAVAILABLE'));
RESET SESSION AUTHORIZATION;
SELECT c.id AS a_consumed_card,c.revision AS a_revision FROM cbt_loyalty.cards c
 JOIN cbt_loyalty.rewards r ON r.card_id=c.id
 WHERE c.customer_id='61000000-0000-4000-8000-000000000001' AND c.closed AND r.disputed \gset
SET SESSION AUTHORIZATION authenticator;
SET ROLE authenticated;
SET request.jwt.claims TO :'admin_claim';
SELECT gen_random_uuid() AS review_key \gset
SELECT pg_temp.check('consumed reward cannot be restored or cleared automatically',
 pg_temp.denied(format('SELECT public.admin_review_loyalty_reward_v1(%L,%L,''clear_dispute'',''No reversal'',gen_random_uuid())',
 :'a_consumed_card',:'a_revision'),'RECONCILIATION_UNAVAILABLE'));
SELECT public.admin_review_loyalty_reward_v1(:'a_consumed_card',:'a_revision','keep_dispute','Manual follow-up',:'review_key') AS event \gset
SELECT pg_temp.check('review retry and conflicting intent are distinguished',
 public.admin_review_loyalty_reward_v1(:'a_consumed_card',:'a_revision','keep_dispute','Manual follow-up',:'review_key')->>'replayed'='true'
 AND pg_temp.denied(format('SELECT public.admin_review_loyalty_reward_v1(%L,%L,''keep_dispute'',''Modified'',%L)',
   :'a_consumed_card',:'a_revision',:'review_key'),'IDEMPOTENCY_CONFLICT'));
SELECT pg_temp.check('stale dispute revision cannot write',
 pg_temp.denied(format('SELECT public.admin_review_loyalty_reward_v1(%L,%L,''keep_dispute'',''Stale'',gen_random_uuid())',
   :'a_consumed_card',:'a_revision'),'RECONCILIATION_CONFLICT'));
SET request.jwt.claims TO :'d_claim';
SELECT pg_temp.check('CUSTOMER cannot resolve an ADMIN dispute',
 pg_temp.denied(format('SELECT public.admin_review_loyalty_reward_v1(%L,%L,''keep_dispute'',''Forbidden'',gen_random_uuid())',
  :'a_consumed_card',:'a_revision'),'42501'));
RESET SESSION AUTHORIZATION;
SELECT pg_temp.check('review history appends one immutable event',
 (SELECT count(*)=1 FROM cbt_loyalty.reward_review_history WHERE card_id=:'a_consumed_card'));

SET SESSION AUTHORIZATION authenticator;
SET ROLE authenticated;
SET request.jwt.claims TO :'admin_claim';
SELECT public.admin_reconcile_v1('61300000-0000-4000-8000-000000000008','payment','pending',
 NULL,'manual','Evidence interrupted',1,gen_random_uuid()) AS r \gset
RESET SESSION AUTHORIZATION;
SELECT revision AS disputed_d_revision FROM cbt_loyalty.cards WHERE id=:'d_card' \gset
SET SESSION AUTHORIZATION authenticator;
SET ROLE authenticated;
SELECT pg_temp.check('an unresolved correction keeps an outstanding reward blocked',
 pg_temp.denied(format('SELECT public.admin_review_loyalty_reward_v1(%L,%L,''clear_dispute'',''Missing payment'',gen_random_uuid())',
   :'d_card',:'disputed_d_revision'),'RECONCILIATION_UNAVAILABLE'));
SELECT public.admin_reconcile_v1('61300000-0000-4000-8000-000000000008','payment','reconciled',
 30000,'manual','Source evidence restored',2,gen_random_uuid()) AS r \gset
RESET SESSION AUTHORIZATION;
SELECT revision AS resolved_d_revision FROM cbt_loyalty.cards WHERE id=:'d_card' \gset
SET SESSION AUTHORIZATION authenticator;
SET ROLE authenticated;
SELECT public.admin_review_loyalty_reward_v1(:'d_card',:'resolved_d_revision','clear_dispute',
 'Full collection and pickup verified',gen_random_uuid()) AS r \gset
SET request.jwt.claims TO :'d_claim';
SELECT pg_temp.check('a cleared review frees the same outstanding reward',
 public.get_my_loyalty_v1() @> jsonb_build_object('reward',jsonb_build_object('id',:'d_card','state','available')));
RESET SESSION AUTHORIZATION;

INSERT INTO cbt_loyalty.ordinary_settlement_terms
 (store_id,ordinary_unit_price_vnd,partner_amount_vnd,agreement_ref,settlement_basis,verified_by,verified_at,effective_from)
VALUES ('10000000-0000-4000-8000-000000000001',39000,28211,'synthetic-agreement-v2',
 'Synthetic changed ordinary-sale price band',:'admin',clock_timestamp(),clock_timestamp());
SELECT pg_temp.check('existing held booking keeps original contractual snapshot',
 (SELECT agreement_ref='synthetic-agreement-v1' AND partner_settlement_vnd=27317
  FROM cbt_loyalty.redemptions WHERE reservation_id=:'held'));
UPDATE cbt_loyalty.campaigns SET ends_at=now()-interval '1 minute';
SET SESSION AUTHORIZATION authenticator;
SET ROLE authenticated;
SET request.jwt.claims TO :'d_claim';
SELECT pg_temp.check('campaign closed to earning preserves available Golden Ticket',
 public.get_my_loyalty_v1() @> '{"earningOpen":false,"stamps":3,"reward":{"state":"available"}}');
SELECT public.redeem_my_loyalty_v1(:'d_card',:'bag',:'key')->'reservation'->>'id' AS d_hold \gset
SELECT pg_temp.check('customer ticket read includes authoritative zero-payable pricing',
 public.get_my_reservations_v1(:'d_hold')->0->'reward_pricing'
   @> '{"grossVnd":39000,"discountVnd":39000,"customerPayableVnd":0,"fundingSource":"VNVH","partnerSettlementVnd":null}');
RESET SESSION AUTHORIZATION;
SELECT pg_temp.check('new booking snapshots latest verified ordinary-sale terms',
 (SELECT agreement_ref='synthetic-agreement-v2' AND partner_settlement_vnd=28211
  FROM cbt_loyalty.redemptions WHERE reservation_id=:'d_hold'));
UPDATE auth.users SET email='loyalty-fixture@example.test' WHERE id=:'d';
UPDATE cbt_email.reservation_confirmation
  SET next_attempt_at=CASE WHEN reservation_id=:'d_hold'::uuid
    THEN clock_timestamp()-interval '1 second' ELSE clock_timestamp()+interval '1 day' END;
SET ROLE service_role;
SELECT pg_temp.check('actual EMAIL-02 claim uses zero customer payable for reward',
 public.claim_reservation_confirmation_v1() @>
 jsonb_build_object('reservationId',:'d_hold','totalVnd',39000,'rewardDiscountVnd',39000,'customerPayableVnd',0));
RESET ROLE;
UPDATE cbt_loyalty.campaigns SET suspended=true;
SET SESSION AUTHORIZATION authenticator;
SET ROLE authenticated;
SELECT pg_temp.check('suspension preserves cancellation and in-flight ticket identity',
 public.cancel_reservation_v1(:'d_hold')->>'status'='cancelled'
 AND public.get_my_loyalty_v1()->'reward'->>'id'=:'d_card');
RESET SESSION AUTHORIZATION;
ROLLBACK;
