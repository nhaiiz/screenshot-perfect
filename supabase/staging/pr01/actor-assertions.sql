-- Included only by the guarded runner, AFTER SET LOCAL ROLE and fixed JWT claims.
-- Every assertion executes as anon/authenticated, not postgres/service_role.
DO $tests$
DECLARE
  t text;
  op text;
  cmd text;
  f record;
  n integer;
  checks integer := 0;
  actor text;
  actor_index integer;
  run_id uuid;
  claims jsonb;
  v oid;
  base_name text;
  expected_columns text[];
  actual_columns text[];
  expected_types text[];
  actual_types text[];
  base_oid oid;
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
  IF has_schema_privilege(current_user,'public','CREATE') THEN
    RAISE EXCEPTION 'Client can create public objects';
  END IF;
  checks := checks+1;
  FOREACH t IN ARRAY ARRAY['stores','rescue_bags','orders','bag_requests'] LOOP
    IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid=format('public.%I',t)::regclass) THEN
      RAISE EXCEPTION 'RLS disabled';
    END IF;
    checks := checks+1;
    FOREACH op IN ARRAY ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN'] LOOP
      IF has_table_privilege(current_user,format('public.%I',t),op) THEN
        RAISE EXCEPTION 'Unexpected direct table privilege';
      END IF;
      checks := checks+1;
    END LOOP;
    FOREACH op IN ARRAY ARRAY['SELECT','INSERT','UPDATE','REFERENCES'] LOOP
      IF has_any_column_privilege(current_user,format('public.%I',t),op) THEN
        RAISE EXCEPTION 'Unexpected column privilege';
      END IF;
      checks := checks+1;
    END LOOP;
    FOREACH cmd IN ARRAY ARRAY[
      format('SELECT * FROM public.%I LIMIT 1',t),
      format('INSERT INTO public.%I DEFAULT VALUES',t),
      format('UPDATE public.%I SET id=id',t),
      format('DELETE FROM public.%I',t),
      format('TRUNCATE TABLE public.%I CASCADE',t)
    ] LOOP
      BEGIN
        EXECUTE cmd;
        RAISE EXCEPTION 'Unauthorized operation succeeded';
      EXCEPTION WHEN insufficient_privilege THEN NULL;
      END;
      checks := checks+1;
    END LOOP;
  END LOOP;
  -- Direct cross-customer lookup must not become an ID-only ownership path.
  BEGIN
    PERFORM customer_phone FROM public.orders
      WHERE id IN ('30000000-0000-4000-8000-000000000001'::uuid,
                   '30000000-0000-4000-8000-000000000002'::uuid);
    RAISE EXCEPTION 'Cross-customer data accessible';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  checks := checks+1;
  SELECT count(*) INTO n FROM pg_proc p JOIN pg_namespace ns ON ns.oid=p.pronamespace
  WHERE ns.nspname='public' AND p.proname IN (
    'get_orders_by_ids','reserve_rescue_bag','mark_order_pending','rate_order',
    'release_expired_holds','store_get_dashboard','store_deliver_order',
    'store_update_stock','store_submit_bag_request');
  IF n<>9 THEN RAISE EXCEPTION 'Unexpected RPC inventory/overload'; END IF;
  checks := checks+1;
  FOR f IN SELECT p.oid,p.prosecdef FROM pg_proc p JOIN pg_namespace ns ON ns.oid=p.pronamespace
    WHERE ns.nspname='public' AND p.proname IN (
      'get_orders_by_ids','reserve_rescue_bag','mark_order_pending','rate_order',
      'release_expired_holds','store_get_dashboard','store_deliver_order',
      'store_update_stock','store_submit_bag_request') LOOP
    IF NOT f.prosecdef OR has_function_privilege(current_user,f.oid,'EXECUTE') THEN
      RAISE EXCEPTION 'Legacy definer exposure or changed security mode';
    END IF;
    checks := checks+1;
  END LOOP;
  BEGIN
    PERFORM * FROM public.get_orders_by_ids(ARRAY['30000000-0000-4000-8000-000000000001'::uuid]);
    RAISE EXCEPTION 'Legacy RPC callable';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  checks := checks+1;
  -- Positive controls: access must not merely fail because every object is broken.
  SELECT count(*) INTO n FROM public.catalog_stores;
  IF n<>2 THEN RAISE EXCEPTION 'Expected two synthetic public stores'; END IF;
  checks := checks+1;
  SELECT count(*) INTO n FROM public.catalog_rescue_bags;
  IF n<>5 THEN RAISE EXCEPTION 'Expected five synthetic public bags'; END IF;
  checks := checks+1;
  IF EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid IN
       ('public.catalog_stores'::regclass,'public.catalog_rescue_bags'::regclass)
       AND a.attnum>0 AND NOT a.attisdropped
       AND a.attname IN ('staff_pin','bank_info','customer_phone')) THEN
    RAISE EXCEPTION 'Sensitive column in public projection';
  END IF;
  checks := checks+1;
  BEGIN
    EXECUTE 'SELECT staff_pin, bank_info FROM public.catalog_stores';
    RAISE EXCEPTION 'Store secrets exposed';
  EXCEPTION WHEN undefined_column THEN NULL;
  END;
  checks := checks+1;
  BEGIN
    EXECUTE 'SELECT customer_phone FROM public.catalog_rescue_bags';
    RAISE EXCEPTION 'Customer phone exposed';
  EXCEPTION WHEN undefined_column THEN NULL;
  END;
  checks := checks+1;
  FOREACH t IN ARRAY ARRAY['catalog_stores','catalog_rescue_bags'] LOOP
    v := format('public.%I',t)::regclass;
    IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid=v AND c.relkind='v'
        AND pg_get_userbyid(c.relowner)='postgres'
        AND ARRAY(SELECT opt FROM unnest(c.reloptions) opt ORDER BY opt)=ARRAY['security_barrier=true']) THEN
      RAISE EXCEPTION 'Catalog owner/security options mismatch';
    END IF;
    checks := checks+1;
    IF t='catalog_stores' THEN
      expected_columns := ARRAY['id','slug','name','category','distance_km','address','emoji',
        'allergens','trust_badge','rating','review_count','created_at'];
      base_name := 'stores';
    ELSE
      expected_columns := ARRAY['id','store_id','title','original_price','min_value','rescue_price',
        'stock','pickup_window','opens_at','closes_at','active_date','created_at'];
      base_name := 'rescue_bags';
    END IF;
    base_oid := format('public.%I',base_name)::regclass;
    IF base_name='stores' THEN
      expected_types := ARRAY['uuid','text','text','text','numeric(3,1)','text','text','text',
        'text','numeric(2,1)','integer','timestamp with time zone'];
    ELSE
      expected_types := ARRAY['uuid','uuid','text','integer','integer','integer','integer','text',
        'timestamp with time zone','timestamp with time zone','date','timestamp with time zone'];
    END IF;
    SELECT array_agg(a.attname::text ORDER BY a.attnum),
           array_agg(format_type(a.atttypid,a.atttypmod) ORDER BY a.attnum)
    INTO actual_columns,actual_types
    FROM pg_attribute a WHERE a.attrelid=v AND a.attnum>0 AND NOT a.attisdropped;
    IF actual_columns IS DISTINCT FROM expected_columns
       OR actual_types IS DISTINCT FROM expected_types THEN
      RAISE EXCEPTION 'Catalog output names/order/types mismatch';
    END IF;
    -- Verify base dependencies rather than comparing PostgreSQL-rendered SQL.
    -- Each output must be a directly updatable base column (not an expression).
    -- This checks structure only; no caller write privilege is granted by it.
    IF (pg_relation_is_updatable(v,false) & 28) <> 28
       OR EXISTS (
         SELECT 1 FROM pg_attribute a
         LEFT JOIN pg_attribute b ON b.attrelid=base_oid AND b.attname=a.attname
           AND b.attnum>0 AND NOT b.attisdropped
         WHERE a.attrelid=v AND a.attnum>0 AND NOT a.attisdropped
           AND (b.attnum IS NULL OR a.atttypid<>b.atttypid OR a.atttypmod<>b.atttypmod
                OR a.attcollation<>b.attcollation
                OR NOT pg_column_is_updatable(v,a.attnum,false))) THEN
      RAISE EXCEPTION 'Catalog must project direct compatible base columns';
    END IF;
    IF (SELECT count(*) FROM pg_rewrite WHERE ev_class=v AND rulename='_RETURN')<>1
       OR EXISTS (
         SELECT 1 FROM pg_depend d JOIN pg_rewrite r ON r.oid=d.objid
         WHERE d.classid='pg_rewrite'::regclass AND r.ev_class=v AND r.rulename='_RETURN'
           AND d.refclassid='pg_class'::regclass AND d.refobjid NOT IN (v,base_oid))
       OR EXISTS (
         SELECT 1 FROM pg_depend d JOIN pg_rewrite r ON r.oid=d.objid
         WHERE d.classid='pg_rewrite'::regclass AND r.ev_class=v AND r.rulename='_RETURN'
           AND d.refclassid='pg_proc'::regclass)
       OR ARRAY(
         SELECT DISTINCT d.refobjsubid FROM pg_depend d JOIN pg_rewrite r ON r.oid=d.objid
         WHERE d.classid='pg_rewrite'::regclass AND r.ev_class=v AND r.rulename='_RETURN'
           AND d.refclassid='pg_class'::regclass AND d.refobjid=base_oid AND d.refobjsubid>0
         ORDER BY d.refobjsubid)
          IS DISTINCT FROM ARRAY(
            SELECT b.attnum::integer FROM pg_attribute b WHERE b.attrelid=base_oid
              AND b.attnum>0 AND NOT b.attisdropped AND b.attname=ANY(expected_columns)
            ORDER BY b.attnum) THEN
      RAISE EXCEPTION 'Catalog dependencies include missing/unapproved objects or columns';
    END IF;
    checks := checks+1;
    FOREACH op IN ARRAY ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN'] LOOP
      IF has_table_privilege(current_user,v,op) IS DISTINCT FROM (op='SELECT') THEN
        RAISE EXCEPTION 'Unexpected effective catalog privilege';
      END IF;
      checks := checks+1;
    END LOOP;
    FOREACH op IN ARRAY ARRAY['INSERT','UPDATE','REFERENCES'] LOOP
      IF has_any_column_privilege(current_user,v,op) THEN
        RAISE EXCEPTION 'Catalog column writable';
      END IF;
      checks := checks+1;
    END LOOP;
    FOREACH cmd IN ARRAY ARRAY[
      format('INSERT INTO public.%I DEFAULT VALUES',t),
      format('UPDATE public.%I SET id=id',t),format('DELETE FROM public.%I',t)
    ] LOOP
      BEGIN
        EXECUTE cmd;
        RAISE EXCEPTION 'Public projection writable';
      EXCEPTION WHEN insufficient_privilege THEN NULL;
      END;
      checks := checks+1;
    END LOOP;
  END LOOP;
  IF checks<>123 THEN RAISE EXCEPTION 'Incomplete assertion execution'; END IF;
  PERFORM set_config('cbt.pr01.completion',jsonb_build_object(
    'suite','pr01-acl-v2','actor',actor,'role',current_user,'sub',claims->>'sub',
    'run_id',run_id,'assertions',checks,'status','passed')::text,true);
END
$tests$;
SELECT current_setting('cbt.pr01.completion',true);
