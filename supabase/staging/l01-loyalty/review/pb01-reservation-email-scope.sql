-- Review candidate. Apply separately after EMAIL-02 and L01 on the verified Staging target.
BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';

DO $preflight$
BEGIN
  IF current_user <> 'postgres'
     OR NOT EXISTS (
        SELECT FROM pg_proc WHERE oid=to_regprocedure('public.claim_reservation_confirmation_v1()')
          AND proowner=current_user::regrole AND prosecdef
     )
     OR to_regprocedure('cbt_loyalty.reservation_pricing(uuid)') IS NULL
     OR to_regprocedure('public.finish_reservation_confirmation_v1(uuid,uuid,text,uuid)') IS NULL
  THEN RAISE EXCEPTION 'EMAIL_02_AND_L01_REQUIRED';
  END IF;
END
$preflight$;

CREATE FUNCTION public.claim_reservation_confirmation_v2(p_not_before timestamptz, p_only_reservation uuid DEFAULT NULL)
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
  IF p_not_before IS NULL OR NOT isfinite(p_not_before) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_EMAIL_SCOPE';
  END IF;
  SELECT * INTO job FROM cbt_email.reservation_confirmation
  WHERE state = 'pending' AND next_attempt_at <= checked_at
    AND queued_at >= p_not_before
    AND EXISTS (SELECT FROM cbt_reservation.reservations r
      WHERE r.id = reservation_id AND r.created_at >= p_not_before)
    AND (p_only_reservation IS NULL OR reservation_id = p_only_reservation)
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

REVOKE ALL ON FUNCTION public.claim_reservation_confirmation_v2(timestamptz,uuid)
  FROM PUBLIC, anon, authenticated, authenticator, service_role;
GRANT EXECUTE ON FUNCTION public.claim_reservation_confirmation_v2(timestamptz,uuid) TO service_role;
COMMIT;
