-- REVIEW CANDIDATE. Disable BFF_BAG_IMAGES_ENABLED and save the references first.
BEGIN;
SET LOCAL lock_timeout = '3s';
DROP FUNCTION public.admin_bag_image_v1(uuid,text,text);
DROP VIEW public.catalog_bag_images_v1;
ALTER TABLE public.rescue_bags DROP COLUMN image_path;
NOTIFY pgrst, 'reload schema';
COMMIT;
