-- Run only on a newly initialized disposable PostgreSQL database.
\set ON_ERROR_STOP on
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE authenticator;
CREATE ROLE service_role;
CREATE TABLE public.stores (id integer PRIMARY KEY, publication_state text NOT NULL);
CREATE TABLE public.rescue_bags (id uuid PRIMARY KEY, store_id integer REFERENCES public.stores, stock int, scheduled bool);
ALTER TABLE public.rescue_bags ENABLE ROW LEVEL SECURITY;
CREATE VIEW public.catalog_reservation_bags_v1 AS
 SELECT b.id, now() AS "pickupStartsAt" FROM public.rescue_bags b
 JOIN public.stores s ON b.store_id=s.id WHERE s.publication_state='ACTIVE' AND b.scheduled;
INSERT INTO public.stores VALUES (1,'ACTIVE');
INSERT INTO public.rescue_bags VALUES
 ('20000000-0000-4000-8000-000000000001',1,4,true),
 ('20000000-0000-4000-8000-000000000002',1,3,false);
\ir ../review/bag-images.sql

SET ROLE service_role;
DO $$
DECLARE
  a uuid := '20000000-0000-4000-8000-000000000001';
  b uuid := '20000000-0000-4000-8000-000000000002';
  first_path text := a::text || '/' || repeat('a',64) || '.webp';
  next_path text := a::text || '/' || repeat('b',64) || '.webp';
BEGIN
  IF public.admin_bag_image_v1(a,NULL,NULL)->>'image_path' IS NOT NULL
     OR public.admin_bag_image_v1(a,NULL,first_path)->>'image_path' IS DISTINCT FROM first_path
     OR public.admin_bag_image_v1(a,NULL,next_path)->>'status' IS DISTINCT FROM 'conflict'
     OR public.admin_bag_image_v1(a,first_path,next_path)->>'image_path' IS DISTINCT FROM next_path
     OR public.admin_bag_image_v1(a,first_path,next_path)->>'image_path' IS DISTINCT FROM next_path
     OR public.admin_bag_image_v1(b,NULL,b::text || '/' || repeat('c',64) || '.webp')->>'status' IS DISTINCT FROM 'ok' THEN
    RAISE EXCEPTION 'B01 ATTACH FAILED';
  END IF;
  BEGIN
    PERFORM public.admin_bag_image_v1(a,next_path,'https://untrusted.invalid/a.webp');
    RAISE EXCEPTION 'B01 UNSAFE PATH ACCEPTED';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END;
$$;
RESET ROLE;

SET ROLE anon;
DO $$
BEGIN
  IF (SELECT count(*) FROM public.catalog_bag_images_v1) <> 1
     OR (SELECT right(image_path,69) FROM public.catalog_bag_images_v1) <> repeat('b',64) || '.webp'
     OR has_function_privilege('public.admin_bag_image_v1(uuid,text,text)','EXECUTE')
     OR has_column_privilege('public.rescue_bags','image_path','SELECT')
     OR has_column_privilege('authenticated','public.rescue_bags','image_path','UPDATE')
     OR has_function_privilege('authenticated','public.admin_bag_image_v1(uuid,text,text)','EXECUTE') THEN
    RAISE EXCEPTION 'B01 PUBLIC BOUNDARY FAILED';
  END IF;
END;
$$;
RESET ROLE;
UPDATE public.stores SET publication_state='INACTIVE';
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.catalog_bag_images_v1)
     OR (SELECT sum(stock) FROM public.rescue_bags) <> 7 THEN
    RAISE EXCEPTION 'B01 VISIBILITY OR INVENTORY FAILED';
  END IF;
END;
$$;
\ir ../review/rollback.sql
DO $$
BEGIN
  IF to_regclass('public.catalog_bag_images_v1') IS NOT NULL
     OR to_regprocedure('public.admin_bag_image_v1(uuid,text,text)') IS NOT NULL
     OR (SELECT sum(stock) FROM public.rescue_bags) <> 7 THEN
    RAISE EXCEPTION 'B01 ROLLBACK FAILED';
  END IF;
END;
$$;
\echo B01_NATIVE_PASS
