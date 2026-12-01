-- Run after native.sql and concurrency.ts on the isolated PostgreSQL fixture.
BEGIN;
DO $$
BEGIN
  IF current_setting('data_directory') !~ '[/\\]\.l01-pg[^/\\]*$'
     OR NOT EXISTS (SELECT FROM cbt_loyalty.campaigns WHERE settlement_basis_ref='synthetic-contract-only')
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
UPDATE cbt_loyalty.campaigns SET suspended=true;
SET SESSION AUTHORIZATION authenticator;
SET ROLE authenticated;
SELECT pg_temp.check('suspension preserves cancellation and in-flight ticket identity',
 public.cancel_reservation_v1(:'d_hold')->>'status'='cancelled'
 AND public.get_my_loyalty_v1()->'reward'->>'id'=:'d_card');
RESET SESSION AUTHORIZATION;
ROLLBACK;
