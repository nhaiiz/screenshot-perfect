-- REVIEW CANDIDATE. Apply only after separate approval, on the verified project.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
SET LOCAL search_path = pg_catalog;

DO $preflight$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_class
     WHERE oid = 'public.rescue_bags'::regclass AND relowner = current_user::regrole
       AND relrowsecurity AND NOT relforcerowsecurity
  ) THEN
    RAISE EXCEPTION 'B01_REQUIRES_PR01_TABLE_OWNER';
  END IF;
  IF to_regclass('public.catalog_reservation_bags_v1') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.stores'::regclass
                     AND attname = 'publication_state' AND NOT attisdropped) THEN
    RAISE EXCEPTION 'B01_REQUIRES_PUBLISHED_PARTNER_CATALOG';
  END IF;
END;
$preflight$;

ALTER TABLE public.rescue_bags ADD COLUMN image_path text;
ALTER TABLE public.rescue_bags ADD CONSTRAINT rescue_bags_image_path_check
  CHECK (image_path IS NULL OR image_path ~ ('^' || id::text || '/[0-9a-f]{64}[.]webp$'));

CREATE VIEW public.catalog_bag_images_v1 WITH (security_barrier = true) AS
SELECT b.id, b.image_path
FROM public.rescue_bags b
JOIN public.catalog_reservation_bags_v1 catalog ON catalog.id = b.id
JOIN public.stores s ON s.id = b.store_id
WHERE b.image_path IS NOT NULL AND s.publication_state = 'ACTIVE'
  AND catalog."pickupStartsAt" IS NOT NULL;

REVOKE ALL ON public.catalog_bag_images_v1 FROM PUBLIC, anon, authenticated, authenticator, service_role;
GRANT SELECT ON public.catalog_bag_images_v1 TO anon, authenticated;

-- Only the BFF's server credential may attach a verified object. Browser ADMIN
-- JWTs use the same BFF authorization gate as the remaining Admin mutations.
CREATE FUNCTION public.admin_bag_image_v1(p_bag_id uuid, p_expected_path text, p_image_path text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
SET row_security = on
AS $rpc$
DECLARE current_path text;
BEGIN
  IF p_image_path IS NULL THEN
    SELECT b.image_path INTO current_path FROM public.rescue_bags b WHERE b.id = p_bag_id;
  ELSE
    SELECT b.image_path INTO current_path FROM public.rescue_bags b WHERE b.id = p_bag_id FOR UPDATE;
  END IF;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','not_found'); END IF;
  IF p_image_path IS NOT NULL AND current_path IS DISTINCT FROM p_image_path THEN
    IF current_path IS DISTINCT FROM p_expected_path THEN
      RETURN jsonb_build_object('status','conflict');
    END IF;
    UPDATE public.rescue_bags SET image_path = p_image_path WHERE id = p_bag_id;
    current_path := p_image_path;
  END IF;
  RETURN jsonb_build_object('status','ok','image_path', current_path);
END;
$rpc$;

REVOKE ALL ON FUNCTION public.admin_bag_image_v1(uuid,text,text)
  FROM PUBLIC, anon, authenticated, authenticator, service_role;
GRANT EXECUTE ON FUNCTION public.admin_bag_image_v1(uuid,text,text) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
