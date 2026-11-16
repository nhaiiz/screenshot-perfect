-- PR01 staging candidate ONLY. Not applied. Does not establish migration history.
-- Explicit TASK09A scope authorizes preparing this migration; AGENTS.md unchanged.
-- BREAKING on staging: no guest/account/store/admin role model is invented.
BEGIN;
SET LOCAL search_path = pg_catalog, public;

-- Unexpected baseline policy additions need review, not silent removal.
DO $check$
BEGIN
  IF (SELECT count(*) FROM pg_policy p WHERE p.polrelid IN
      ('public.stores'::regclass,'public.rescue_bags'::regclass,
       'public.orders'::regclass,'public.bag_requests'::regclass)) <> 6 THEN
    RAISE EXCEPTION 'Expected six reviewed legacy policies; stop for drift review';
  END IF;
END
$check$;

DROP POLICY "Admin full stores" ON public.stores;
DROP POLICY "Public read stores" ON public.stores;
DROP POLICY "Admin full bags" ON public.rescue_bags;
DROP POLICY "Public read bags" ON public.rescue_bags;
DROP POLICY "Admin full orders" ON public.orders;
DROP POLICY "Admin full requests" ON public.bag_requests;

ALTER TABLE public.stores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rescue_bags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bag_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.stores, public.rescue_bags,
  public.orders, public.bag_requests FROM PUBLIC, anon, authenticated;
REVOKE CREATE ON SCHEMA public FROM PUBLIC, anon, authenticated;

-- Table revocation alone does not remove column-level grants.
DO $columns$
DECLARE
  t text;
  cols text;
BEGIN
  FOREACH t IN ARRAY ARRAY['stores','rescue_bags','orders','bag_requests'] LOOP
    SELECT string_agg(quote_ident(a.attname), ', ' ORDER BY a.attnum) INTO cols
    FROM pg_attribute a WHERE a.attrelid=format('public.%I',t)::regclass
      AND a.attnum>0 AND NOT a.attisdropped;
    EXECUTE format('REVOKE SELECT (%s), INSERT (%s), UPDATE (%s), REFERENCES (%s) ON TABLE public.%I FROM PUBLIC, anon, authenticated',cols,cols,cols,cols,t);
  END LOOP;
END
$columns$;

REVOKE ALL PRIVILEGES ON FUNCTION public.get_orders_by_ids(uuid[]),
 public.reserve_rescue_bag(uuid,text), public.mark_order_pending(uuid),
 public.rate_order(uuid,integer,text[]), public.release_expired_holds(),
 public.store_get_dashboard(text,text), public.store_deliver_order(uuid,text,text),
 public.store_update_stock(uuid,text,text,integer),
 public.store_submit_bag_request(text,text,text,integer,integer,integer,text)
 FROM PUBLIC, anon, authenticated;

-- Intentionally owner-rights read projections: callers have NO base-table access.
-- Do not switch to security_invoker without redesigning base-column grants/RLS.
-- Explicit column lists, no dynamic SQL or caller-dependent privilege bypass.
CREATE VIEW public.catalog_stores WITH (security_barrier=true) AS
 SELECT id,slug,name,category,distance_km,address,emoji,allergens,trust_badge,
        rating,review_count,created_at
 FROM public.stores;
ALTER VIEW public.catalog_stores OWNER TO postgres;
CREATE VIEW public.catalog_rescue_bags WITH (security_barrier=true) AS
 SELECT id,store_id,title,original_price,min_value,rescue_price,stock,pickup_window,
        opens_at,closes_at,active_date,created_at
 FROM public.rescue_bags;
ALTER VIEW public.catalog_rescue_bags OWNER TO postgres;
-- Remove provider default write grants from newly created views too.
REVOKE ALL PRIVILEGES ON TABLE public.catalog_stores, public.catalog_rescue_bags
 FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.catalog_stores, public.catalog_rescue_bags
 TO anon, authenticated, service_role;

-- Preserve postgres/service_role as explicit trusted backend operators only.
-- Definer bodies/payment states/stock semantics are NOT rewritten in PR01.
-- Future objects still require explicit ACL review; existing broad provider
-- default privileges are not silently rewritten globally in this migration.
-- Effective-permission postconditions: includes PUBLIC and inherited grants.
-- Abort instead of altering managed memberships or accepting policy drift.
DO $postconditions$
DECLARE
  actor text;
  t text;
  privilege text;
  f record;
  v oid;
  expected_columns text[];
  actual_columns text[];
  expected_types text[];
  actual_types text[];
  base_oid oid;
  base_name text;
  signatures text[] := ARRAY[
    'public.get_orders_by_ids(uuid[])','public.reserve_rescue_bag(uuid,text)',
    'public.mark_order_pending(uuid)','public.rate_order(uuid,integer,text[])',
    'public.release_expired_holds()','public.store_get_dashboard(text,text)',
    'public.store_deliver_order(uuid,text,text)','public.store_update_stock(uuid,text,text,integer)',
    'public.store_submit_bag_request(text,text,text,integer,integer,integer,text)'];
  expected_functions oid[];
BEGIN
  SELECT array_agg(to_regprocedure(s)::oid) INTO expected_functions FROM unnest(signatures) s;
  IF array_position(expected_functions,NULL) IS NOT NULL OR
     (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='public' AND p.proname IN (
        'get_orders_by_ids','reserve_rescue_bag','mark_order_pending','rate_order',
        'release_expired_holds','store_get_dashboard','store_deliver_order',
        'store_update_stock','store_submit_bag_request'))<>9 THEN
    RAISE EXCEPTION 'Legacy function signature/overload drift';
  END IF;
  FOR f IN SELECT p.oid,p.prosecdef,p.proowner,p.prokind FROM pg_proc p
    JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public'
    AND p.proname IN ('get_orders_by_ids','reserve_rescue_bag','mark_order_pending',
      'rate_order','release_expired_holds','store_get_dashboard','store_deliver_order',
      'store_update_stock','store_submit_bag_request') LOOP
    IF NOT (f.oid=ANY(expected_functions)) OR NOT f.prosecdef OR f.prokind<>'f'
       OR pg_get_userbyid(f.proowner)<>'postgres' THEN
      RAISE EXCEPTION 'Unexpected legacy routine identity/security';
    END IF;
  END LOOP;

  FOREACH actor IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname=actor AND NOT rolsuper AND NOT rolbypassrls)
       OR pg_has_role(actor,'postgres','MEMBER') OR pg_has_role(actor,'service_role','MEMBER') THEN
      RAISE EXCEPTION 'Client role has privileged attributes or membership';
    END IF;
    IF has_schema_privilege(actor,'public','CREATE') THEN
      RAISE EXCEPTION 'Effective client CREATE privilege remains';
    END IF;
    FOREACH t IN ARRAY ARRAY['stores','rescue_bags','orders','bag_requests'] LOOP
      IF NOT (SELECT c.relrowsecurity AND pg_get_userbyid(c.relowner)='postgres'
              FROM pg_class c WHERE c.oid=format('public.%I',t)::regclass)
         OR EXISTS (SELECT 1 FROM pg_policy WHERE polrelid=format('public.%I',t)::regclass) THEN
        RAISE EXCEPTION 'Unexpected base-table owner/RLS/policy state';
      END IF;
      FOREACH privilege IN ARRAY ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN'] LOOP
        IF has_table_privilege(actor,format('public.%I',t),privilege) THEN
          RAISE EXCEPTION 'Effective client base-table privilege remains';
        END IF;
      END LOOP;
      FOREACH privilege IN ARRAY ARRAY['SELECT','INSERT','UPDATE','REFERENCES'] LOOP
        IF has_any_column_privilege(actor,format('public.%I',t),privilege) THEN
          RAISE EXCEPTION 'Effective client base-column privilege remains';
        END IF;
      END LOOP;
    END LOOP;
    FOREACH v IN ARRAY expected_functions LOOP
      IF has_function_privilege(actor,v,'EXECUTE') THEN
        RAISE EXCEPTION 'Effective legacy EXECUTE remains';
      END IF;
    END LOOP;

    FOREACH t IN ARRAY ARRAY['catalog_stores','catalog_rescue_bags'] LOOP
      v := format('public.%I',t)::regclass;
      IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid=v AND c.relkind='v'
          AND pg_get_userbyid(c.relowner)='postgres'
          AND ARRAY(SELECT opt FROM unnest(c.reloptions) opt ORDER BY opt)=ARRAY['security_barrier=true']) THEN
        RAISE EXCEPTION 'Catalog owner/security options mismatch';
      END IF;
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
      IF NOT has_table_privilege(actor,v,'SELECT') THEN
        RAISE EXCEPTION 'Catalog positive SELECT privilege missing';
      END IF;
      FOREACH privilege IN ARRAY ARRAY['INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN'] LOOP
        IF has_table_privilege(actor,v,privilege) THEN
          RAISE EXCEPTION 'Effective catalog write/control privilege remains';
        END IF;
      END LOOP;
      FOREACH privilege IN ARRAY ARRAY['INSERT','UPDATE','REFERENCES'] LOOP
        IF has_any_column_privilege(actor,v,privilege) THEN
          RAISE EXCEPTION 'Effective catalog column-write privilege remains';
        END IF;
      END LOOP;
    END LOOP;
  END LOOP;
END
$postconditions$;

COMMIT;
