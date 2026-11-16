-- REVIEW ONLY / NOT EXECUTED OR DATABASE-VALIDATED.
-- INCOMPLETE CURRENT-STATE FRAGMENT, NOT AN EMPTY-DATABASE BASELINE.
-- Evidence: operator-provided TASK04 catalog findings, not original DDL.
-- Reproduces broad legacy CRUD grants for isolated characterization ONLY.
-- Do not deploy this fragment as a security fix or apply it to production.
-- All four relations and roles must already exist from a separately reviewed
-- baseline. Missing prerequisites fail the transaction; do not add IF EXISTS.
-- No policy names/bodies, FORCE flags, owners or CREATE TABLE are guessed.
-- Existing permissive policies could make these grants dangerous: review the
-- complete policy set and isolate staging before separately approving execution.
-- Operator must independently verify the DB target, not just its display name.
BEGIN;

ALTER TABLE public.stores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rescue_bags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bag_requests ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE
  ON TABLE public.stores, public.rescue_bags,
           public.orders, public.bag_requests
  TO anon, authenticated;

COMMIT;
