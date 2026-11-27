-- D3 review candidate. Install separately before a D3 BFF release.
BEGIN;

-- The installer must have ADMIN OPTION on cbt_pickup_api and be able to grant
-- CREATE on public. The temporary grants below must not overwrite existing grants.
DO $$
BEGIN
  IF has_schema_privilege('cbt_pickup_api', 'public', 'CREATE') OR EXISTS (
    SELECT FROM pg_auth_members
    WHERE roleid = 'cbt_pickup_api'::regrole
      AND member = CURRENT_USER::regrole AND grantor = CURRENT_USER::regrole
  ) THEN
    RAISE EXCEPTION 'Unexpected pickup installer privileges';
  END IF;
END;
$$;

-- Internal context only. This RPC accounts for attempts, but cannot record a
-- pickup. The BFF validates the signed QR before calling and the PIN before
-- releasing any ticket details or issuing a report proof.
CREATE FUNCTION public.pickup_verification_v2(p_nonce uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp SET row_security = on
AS $$
DECLARE
  ticket record;
  pin cbt_pickup.store_pins;
  checked_at timestamptz;
  deadline timestamptz;
  reported timestamptz;
  phase text;
BEGIN
  SELECT id, store_id, quantity, pickup_starts_at, pickup_ends_at, cancelled_at
  INTO ticket FROM cbt_reservation.reservations WHERE qr_nonce = p_nonce;
  IF NOT FOUND OR ticket.cancelled_at IS NOT NULL
  THEN RETURN '{"status":"invalid"}'::jsonb; END IF;

  checked_at := clock_timestamp();
  SELECT * INTO pin FROM cbt_pickup.store_pins WHERE store_id = ticket.store_id;
  IF NOT FOUND OR pin.revoked_at IS NOT NULL OR checked_at >= pin.expires_at
  THEN RETURN '{"status":"invalid"}'::jsonb; END IF;
  IF NOT cbt_pickup.consume_attempt('ticket', ticket.id, 5)
  THEN RETURN '{"status":"rate_limited"}'::jsonb; END IF;
  IF NOT cbt_pickup.consume_attempt('store', ticket.store_id, 60)
  THEN RETURN '{"status":"rate_limited"}'::jsonb; END IF;

  SELECT reported_at INTO reported FROM cbt_pickup.reports WHERE reservation_id = ticket.id;
  checked_at := clock_timestamp();
  IF checked_at >= pin.expires_at THEN RETURN '{"status":"invalid"}'::jsonb; END IF;
  deadline := ticket.pickup_ends_at + interval '30 minutes';
  phase := CASE
    WHEN reported IS NOT NULL THEN 'already_reported'
    WHEN checked_at < ticket.pickup_starts_at THEN 'verified_early'
    WHEN checked_at < ticket.pickup_ends_at THEN 'eligible'
    WHEN checked_at < deadline THEN 'supplemental'
    ELSE 'reporting_expired'
  END;

  RETURN jsonb_build_object(
    'status', phase, 'reservationId', ticket.id, 'storeId', ticket.store_id,
    'pinVersion', pin.version, 'salt', pin.salt, 'verifier', pin.verifier,
    'quantity', ticket.quantity, 'pickupStartsAt', ticket.pickup_starts_at,
    'pickupEndsAt', ticket.pickup_ends_at, 'reportingDeadline', deadline,
    'verifiedAt', checked_at, 'reportedAt', reported, 'pinExpiresAt', pin.expires_at,
    'proofExpiresAt', CASE WHEN phase IN ('eligible', 'supplemental') THEN
      LEAST(checked_at + interval '5 minutes', pin.expires_at, deadline) END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.pickup_verification_v2(uuid)
  FROM PUBLIC, anon, authenticated, authenticator, service_role;
GRANT EXECUTE ON FUNCTION public.pickup_verification_v2(uuid) TO service_role;
GRANT cbt_pickup_api TO CURRENT_USER WITH SET TRUE, INHERIT FALSE GRANTED BY CURRENT_USER;
GRANT CREATE ON SCHEMA public TO cbt_pickup_api;
ALTER FUNCTION public.pickup_verification_v2(uuid) OWNER TO cbt_pickup_api;
REVOKE CREATE ON SCHEMA public FROM cbt_pickup_api;
REVOKE cbt_pickup_api FROM CURRENT_USER GRANTED BY CURRENT_USER;

COMMIT;
