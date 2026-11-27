-- Temporary SELECT fixture; every assertion runs as the non-bypass actor.
DO $rls$
DECLARE
  t text;
  n bigint;
  checks integer := 0;
  actor text;
  actor_index integer;
  run_id uuid;
  claims jsonb;
BEGIN
  actor := current_setting('cbt.pr01.actor',true);
  run_id := current_setting('cbt.pr01.run_id',true)::uuid;
  claims := current_setting('request.jwt.claims',true)::jsonb;
  actor_index := array_position(ARRAY['anon','customer-a','customer-b','store-owner-attempt',
    'store-staff-attempt','self-promoted-admin-attempt'],actor);
  IF actor_index IS NULL OR run_id IS NULL OR current_user<>
       (CASE WHEN actor='anon' THEN 'anon' ELSE 'authenticated' END)
     OR claims->>'role' IS DISTINCT FROM current_user::text
     OR claims#>>'{app_metadata,role}' IS DISTINCT FROM actor
     OR claims#>>'{user_metadata,role}' IS DISTINCT FROM actor
     OR claims->>'sub' IS DISTINCT FROM (CASE WHEN actor='anon' THEN NULL
       ELSE '90000000-0000-4000-8000-'||lpad((actor_index-1)::text,12,'0') END)
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname=current_user AND NOT rolsuper AND NOT rolbypassrls) THEN
    RAISE EXCEPTION 'Actor context missing, mismatched or privileged';
  END IF;
  checks := checks+1;
  FOREACH t IN ARRAY ARRAY['stores','rescue_bags','orders','bag_requests'] LOOP
    IF NOT has_table_privilege(current_user,format('public.%I',t),'SELECT') THEN
      RAISE EXCEPTION 'Temporary SELECT fixture not established';
    END IF;
    checks := checks+1;
    IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid=format('public.%I',t)::regclass) THEN
      RAISE EXCEPTION 'RLS disabled';
    END IF;
    checks := checks+1;
    EXECUTE format('SELECT count(*) FROM public.%I',t) INTO n;
    IF n<>0 THEN RAISE EXCEPTION 'RLS exposed base rows'; END IF;
    checks := checks+1;
  END LOOP;
  IF checks<>13 THEN RAISE EXCEPTION 'Incomplete assertion execution'; END IF;
  PERFORM set_config('cbt.pr01.completion',jsonb_build_object(
    'suite','pr01-rls-v2','actor',actor,'role',current_user,'sub',claims->>'sub',
    'run_id',run_id,'assertions',checks,'status','passed')::text,true);
END
$rls$;
SELECT current_setting('cbt.pr01.completion',true);
