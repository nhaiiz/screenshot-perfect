-- REVIEW CANDIDATE ONLY. NOT EXECUTED OR DATABASE-VALIDATED.
-- Isolated staging characterization only; legacy authorization is intentionally preserved.
-- Provider prerequisites only: no managed schemas/roles/extensions are recreated.
BEGIN;
DO $check$
BEGIN
  IF to_regprocedure('pg_catalog.gen_random_uuid()') IS NULL THEN
    RAISE EXCEPTION 'Required core UUID function missing';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
             WHERE n.nspname='public' AND c.relname IN ('stores','rescue_bags','orders','bag_requests')) THEN
    RAISE EXCEPTION 'Expected fresh application schema; refusing overwrite';
  END IF;
END
$check$;
COMMIT;
