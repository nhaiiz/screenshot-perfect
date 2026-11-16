-- ATOMIC STAGING BASELINE REVIEW CANDIDATE. NEVER EXECUTED BY THIS TASK.
-- Operator must verify real DB target and approve artifact hash before execution.
-- Preserves known legacy security vulnerabilities; isolate staging.
BEGIN;

-- COMPONENT: 00-prerequisites.sql
-- REVIEW CANDIDATE ONLY. NOT EXECUTED OR DATABASE-VALIDATED.
-- Isolated staging characterization only; legacy authorization is intentionally preserved.
-- Provider prerequisites only: no managed schemas/roles/extensions are recreated.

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


-- COMPONENT: 05-platform-acl-preconditions.sql
-- Provider ACL PRECONDITIONS ONLY. Does not change schemas or managed roles.
-- Refuse incompatible staging instead of rewriting platform ownership/defaults.

DO $check$
DECLARE
  expected jsonb := $acl${"schemas":[{"nspname":"extensions","owner_role":"postgres","explicit_acl":"{postgres=UC/postgres,anon=U/postgres,authenticated=U/postgres,service_role=U/postgres,dashboard_user=UC/postgres}","effective_base_acl":"{postgres=UC/postgres,anon=U/postgres,authenticated=U/postgres,service_role=U/postgres,dashboard_user=UC/postgres}"},{"nspname":"public","owner_role":"pg_database_owner","explicit_acl":"{pg_database_owner=UC/pg_database_owner,=U/pg_database_owner,postgres=U/pg_database_owner,anon=U/pg_database_owner,authenticated=U/pg_database_owner,service_role=U/pg_database_owner}","effective_base_acl":"{pg_database_owner=UC/pg_database_owner,=U/pg_database_owner,postgres=U/pg_database_owner,anon=U/pg_database_owner,authenticated=U/pg_database_owner,service_role=U/pg_database_owner}"}],"defaults":[{"acl":"{postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}","schema_scope":"public","creating_role":"postgres","defaclobjtype":"r"},{"acl":"{postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}","schema_scope":"public","creating_role":"postgres","defaclobjtype":"f"},{"acl":"{postgres=rwU/postgres,anon=rwU/postgres,authenticated=rwU/postgres,service_role=rwU/postgres}","schema_scope":"public","creating_role":"postgres","defaclobjtype":"S"},{"acl":"{postgres=rwU/supabase_admin,anon=rwU/supabase_admin,authenticated=rwU/supabase_admin,service_role=rwU/supabase_admin}","schema_scope":"public","creating_role":"supabase_admin","defaclobjtype":"S"},{"acl":"{postgres=arwdDxtm/supabase_admin,anon=arwdDxtm/supabase_admin,authenticated=arwdDxtm/supabase_admin,service_role=arwdDxtm/supabase_admin}","schema_scope":"public","creating_role":"supabase_admin","defaclobjtype":"r"},{"acl":"{postgres=X/supabase_admin,anon=X/supabase_admin,authenticated=X/supabase_admin,service_role=X/supabase_admin}","schema_scope":"public","creating_role":"supabase_admin","defaclobjtype":"f"}]}$acl$::jsonb;
  r jsonb;
  actual_acl aclitem[];
  actual_owner text;
BEGIN
  IF current_setting('server_version_num')::integer / 10000 <> 17 THEN
    RAISE EXCEPTION 'Expected PostgreSQL 17; review platform compatibility';
  END IF;
  FOR r IN SELECT value FROM jsonb_array_elements(expected->'schemas') LOOP
    SELECT COALESCE(n.nspacl,acldefault('n'::"char",n.nspowner)),pg_get_userbyid(n.nspowner)
    INTO actual_acl,actual_owner FROM pg_namespace n WHERE n.nspname=r->>'nspname';
    IF actual_owner IS DISTINCT FROM r->>'owner_role'
       OR ARRAY(SELECT a::text FROM unnest(actual_acl) a ORDER BY a::text)
          IS DISTINCT FROM ARRAY(SELECT a::text FROM unnest((r->>'effective_base_acl')::aclitem[]) a ORDER BY a::text) THEN
      RAISE EXCEPTION 'Provider schema ACL/owner mismatch; review before proceeding';
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_default_acl d WHERE d.defaclnamespace=0
      OR d.defaclnamespace='public'::regnamespace::oid)
      <> jsonb_array_length(expected->'defaults') THEN
    RAISE EXCEPTION 'Provider default ACL inventory mismatch; review required';
  END IF;
  FOR r IN SELECT value FROM jsonb_array_elements(expected->'defaults') LOOP
    SELECT d.defaclacl INTO actual_acl FROM pg_default_acl d
    JOIN pg_roles roles ON roles.oid=d.defaclrole
    LEFT JOIN pg_namespace n ON n.oid=d.defaclnamespace
    WHERE roles.rolname=r->>'creating_role'
      AND COALESCE(n.nspname,'(global)')=r->>'schema_scope'
      AND d.defaclobjtype::text=r->>'defaclobjtype';
    IF ARRAY(SELECT a::text FROM unnest(actual_acl) a ORDER BY a::text)
       IS DISTINCT FROM ARRAY(SELECT a::text FROM unnest((r->>'acl')::aclitem[]) a ORDER BY a::text) THEN
      RAISE EXCEPTION 'Provider default ACL mismatch; no platform changes performed';
    END IF;
  END LOOP;
END
$check$;


-- COMPONENT: 10-tables-and-indexes.sql
-- REVIEW CANDIDATE ONLY. NOT EXECUTED OR DATABASE-VALIDATED.
-- Isolated staging characterization only; legacy authorization is intentionally preserved.

CREATE TABLE public."stores" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "slug" text NOT NULL,
  "name" text NOT NULL,
  "category" text NOT NULL,
  "distance_km" numeric(3,1) DEFAULT 0.8 NOT NULL,
  "address" text NOT NULL,
  "emoji" text DEFAULT '🛍️'::text NOT NULL,
  "allergens" text DEFAULT ''::text NOT NULL,
  "trust_badge" text DEFAULT 'Chế biến trong ngày'::text NOT NULL,
  "rating" numeric(2,1) DEFAULT 4.8 NOT NULL,
  "review_count" integer DEFAULT 15 NOT NULL,
  "bank_info" text DEFAULT ''::text,
  "staff_pin" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now()
);
ALTER TABLE public."stores" OWNER TO postgres;

CREATE TABLE public."rescue_bags" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "store_id" uuid NOT NULL,
  "title" text NOT NULL,
  "original_price" integer NOT NULL,
  "min_value" integer NOT NULL,
  "rescue_price" integer NOT NULL,
  "stock" integer DEFAULT 0 NOT NULL,
  "pickup_window" text DEFAULT '19:30 – 21:00'::text NOT NULL,
  "opens_at" timestamp with time zone DEFAULT now() NOT NULL,
  "closes_at" timestamp with time zone DEFAULT (now() + '04:00:00'::interval) NOT NULL,
  "active_date" date DEFAULT CURRENT_DATE NOT NULL,
  "created_at" timestamp with time zone DEFAULT now()
);
ALTER TABLE public."rescue_bags" OWNER TO postgres;

CREATE TABLE public."bag_requests" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "store_id" uuid NOT NULL,
  "title" text NOT NULL,
  "min_value" integer NOT NULL,
  "rescue_price" integer NOT NULL,
  "qty" integer NOT NULL,
  "allergens" text DEFAULT ''::text NOT NULL,
  "status" text DEFAULT 'pending'::text NOT NULL,
  "reject_reason" text,
  "created_at" timestamp with time zone DEFAULT now()
);
ALTER TABLE public."bag_requests" OWNER TO postgres;

CREATE TABLE public."orders" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "pickup_code" text NOT NULL,
  "ref_code" text NOT NULL,
  "bag_id" uuid NOT NULL,
  "store_id" uuid NOT NULL,
  "customer_phone" text NOT NULL,
  "qty" integer DEFAULT 1 NOT NULL,
  "gross_amount" integer NOT NULL,
  "merchant_payable" integer NOT NULL,
  "net_revenue" integer NOT NULL,
  "status" text DEFAULT 'hold'::text NOT NULL,
  "hold_until" timestamp with time zone,
  "settled" boolean DEFAULT false NOT NULL,
  "rating" integer,
  "rating_tags" text[] DEFAULT '{}'::text[],
  "created_at" timestamp with time zone DEFAULT now()
);
ALTER TABLE public."orders" OWNER TO postgres;

-- Exact PK/UNIQUE bindings and FKs are applied by 15-constraints.sql.
CREATE UNIQUE INDEX bag_requests_pkey ON public.bag_requests USING btree (id);
CREATE UNIQUE INDEX orders_pkey ON public.orders USING btree (id);
CREATE UNIQUE INDEX rescue_bags_pkey ON public.rescue_bags USING btree (id);
CREATE UNIQUE INDEX stores_pkey ON public.stores USING btree (id);
CREATE UNIQUE INDEX stores_slug_key ON public.stores USING btree (slug);


-- COMPONENT: 15-constraints.sql
-- REVIEW CANDIDATE ONLY. Not executed. Apply after 10, before functions.

SET LOCAL search_path = public, pg_catalog;
ALTER TABLE public."bag_requests" ADD CONSTRAINT "bag_requests_pkey" PRIMARY KEY USING INDEX "bag_requests_pkey";
ALTER TABLE public."orders" ADD CONSTRAINT "orders_pkey" PRIMARY KEY USING INDEX "orders_pkey";
ALTER TABLE public."rescue_bags" ADD CONSTRAINT "rescue_bags_pkey" PRIMARY KEY USING INDEX "rescue_bags_pkey";
ALTER TABLE public."stores" ADD CONSTRAINT "stores_pkey" PRIMARY KEY USING INDEX "stores_pkey";
ALTER TABLE public."stores" ADD CONSTRAINT "stores_slug_key" UNIQUE USING INDEX "stores_slug_key";
ALTER TABLE public."bag_requests" ADD CONSTRAINT "bag_requests_store_id_fkey" FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE CASCADE;
ALTER TABLE public."orders" ADD CONSTRAINT "orders_bag_id_fkey" FOREIGN KEY (bag_id) REFERENCES rescue_bags(id);
ALTER TABLE public."orders" ADD CONSTRAINT "orders_store_id_fkey" FOREIGN KEY (store_id) REFERENCES stores(id);
ALTER TABLE public."rescue_bags" ADD CONSTRAINT "rescue_bags_store_id_fkey" FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE CASCADE;


-- COMPONENT: 20-functions.sql
-- REVIEW CANDIDATE ONLY. NOT EXECUTED OR DATABASE-VALIDATED.
-- Isolated staging characterization only; legacy authorization is intentionally preserved.

SET LOCAL search_path = public, pg_catalog;

CREATE OR REPLACE FUNCTION public.release_expired_holds()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  r record;
BEGIN
  FOR r IN
    UPDATE public.orders
    SET status = 'cancelled'
    WHERE status = 'hold' AND hold_until <= now()
    RETURNING bag_id, qty
  LOOP
    UPDATE public.rescue_bags SET stock = stock + r.qty WHERE id = r.bag_id;
  END LOOP;
END;
$function$;
ALTER FUNCTION public."release_expired_holds"() OWNER TO postgres;

CREATE OR REPLACE FUNCTION public.get_orders_by_ids(p_ids uuid[])
 RETURNS SETOF orders
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public.release_expired_holds();
  RETURN QUERY SELECT * FROM public.orders WHERE id = ANY(p_ids) ORDER BY created_at DESC;
END;
$function$;
ALTER FUNCTION public."get_orders_by_ids"(p_ids uuid[]) OWNER TO postgres;

CREATE OR REPLACE FUNCTION public.mark_order_pending(p_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_order public.orders%ROWTYPE;
BEGIN
  UPDATE public.orders
  SET status = 'pending', hold_until = null
  WHERE id = p_order_id AND status = 'hold'
  RETURNING * INTO v_order;

  RETURN to_jsonb(v_order);
END;
$function$;
ALTER FUNCTION public."mark_order_pending"(p_order_id uuid) OWNER TO postgres;

CREATE OR REPLACE FUNCTION public.rate_order(p_order_id uuid, p_stars integer, p_tags text[])
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  UPDATE public.orders
  SET rating = p_stars, rating_tags = p_tags
  WHERE id = p_order_id AND status = 'delivered';
  RETURN FOUND;
END;
$function$;
ALTER FUNCTION public."rate_order"(p_order_id uuid, p_stars integer, p_tags text[]) OWNER TO postgres;

CREATE OR REPLACE FUNCTION public.reserve_rescue_bag(p_bag_id uuid, p_phone text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_bag public.rescue_bags%ROWTYPE;
  v_code text;
  v_payable integer;
  v_net integer;
  v_order public.orders%ROWTYPE;
BEGIN
  PERFORM public.release_expired_holds();

  SELECT * INTO v_bag FROM public.rescue_bags WHERE id = p_bag_id FOR UPDATE;
  IF v_bag.id IS NULL OR v_bag.stock <= 0 THEN
    RAISE EXCEPTION 'Túi vừa hết hàng, bạn chọn túi khác nhé!';
  END IF;

  UPDATE public.rescue_bags SET stock = stock - 1 WHERE id = p_bag_id;

  v_code := lpad((floor(random() * 9000) + 1000)::int::text, 4, '0');
  v_payable := round(v_bag.rescue_price * 0.75);
  v_net := v_bag.rescue_price - v_payable;

  INSERT INTO public.orders (
    pickup_code, ref_code, bag_id, store_id, customer_phone,
    qty, gross_amount, merchant_payable, net_revenue, status, hold_until
  ) VALUES (
    v_code, 'GC-' || v_code, p_bag_id, v_bag.store_id, p_phone,
    1, v_bag.rescue_price, v_payable, v_net, 'hold', now() + interval '5 minutes'
  ) RETURNING * INTO v_order;

  RETURN to_jsonb(v_order);
END;
$function$;
ALTER FUNCTION public."reserve_rescue_bag"(p_bag_id uuid, p_phone text) OWNER TO postgres;

CREATE OR REPLACE FUNCTION public.store_deliver_order(p_order_id uuid, p_slug text, p_pin text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_store_id uuid;
BEGIN
  SELECT id INTO v_store_id FROM public.stores WHERE slug = p_slug AND staff_pin = p_pin;
  IF v_store_id IS NULL THEN RAISE EXCEPTION 'Sai mã PIN'; END IF;

  UPDATE public.orders
  SET status = 'delivered'
  WHERE id = p_order_id AND store_id = v_store_id AND status = 'paid';

  RETURN FOUND;
END;
$function$;
ALTER FUNCTION public."store_deliver_order"(p_order_id uuid, p_slug text, p_pin text) OWNER TO postgres;

CREATE OR REPLACE FUNCTION public.store_get_dashboard(p_slug text, p_pin text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_store public.stores%ROWTYPE;
BEGIN
  SELECT * INTO v_store FROM public.stores WHERE slug = p_slug AND staff_pin = p_pin;
  IF v_store.id IS NULL THEN
    RAISE EXCEPTION 'Sai mã PIN cửa hàng';
  END IF;

  RETURN jsonb_build_object(
    'store', to_jsonb(v_store),
    'bags', COALESCE((SELECT jsonb_agg(b ORDER BY b.created_at DESC) FROM public.rescue_bags b WHERE b.store_id = v_store.id AND b.active_date = CURRENT_DATE), '[]'::jsonb),
    'requests', COALESCE((SELECT jsonb_agg(r ORDER BY r.created_at DESC) FROM public.bag_requests r WHERE r.store_id = v_store.id), '[]'::jsonb),
    'orders', COALESCE((SELECT jsonb_agg(o ORDER BY o.created_at DESC) FROM public.orders o WHERE o.store_id = v_store.id AND o.status IN ('paid', 'delivered')), '[]'::jsonb)
  );
END;
$function$;
ALTER FUNCTION public."store_get_dashboard"(p_slug text, p_pin text) OWNER TO postgres;

CREATE OR REPLACE FUNCTION public.store_submit_bag_request(p_slug text, p_pin text, p_title text, p_min_value integer, p_rescue_price integer, p_qty integer, p_allergens text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_store_id uuid;
  v_req public.bag_requests%ROWTYPE;
BEGIN
  SELECT id INTO v_store_id FROM public.stores WHERE slug = p_slug AND staff_pin = p_pin;
  IF v_store_id IS NULL THEN RAISE EXCEPTION 'Sai mã PIN'; END IF;

  INSERT INTO public.bag_requests (store_id, title, min_value, rescue_price, qty, allergens)
  VALUES (v_store_id, p_title, p_min_value, p_rescue_price, p_qty, p_allergens)
  RETURNING * INTO v_req;

  RETURN to_jsonb(v_req);
END;
$function$;
ALTER FUNCTION public."store_submit_bag_request"(p_slug text, p_pin text, p_title text, p_min_value integer, p_rescue_price integer, p_qty integer, p_allergens text) OWNER TO postgres;

CREATE OR REPLACE FUNCTION public.store_update_stock(p_bag_id uuid, p_slug text, p_pin text, p_delta integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_store_id uuid;
  v_new_stock integer;
BEGIN
  SELECT id INTO v_store_id FROM public.stores WHERE slug = p_slug AND staff_pin = p_pin;
  IF v_store_id IS NULL THEN RAISE EXCEPTION 'Sai mã PIN'; END IF;

  UPDATE public.rescue_bags
  SET stock = greatest(0, stock + p_delta)
  WHERE id = p_bag_id AND store_id = v_store_id
  RETURNING stock INTO v_new_stock;

  RETURN v_new_stock;
END;
$function$;
ALTER FUNCTION public."store_update_stock"(p_bag_id uuid, p_slug text, p_pin text, p_delta integer) OWNER TO postgres;



-- COMPONENT: 30-legacy-rls-and-known-grants.sql
-- REVIEW CANDIDATE ONLY. NOT EXECUTED OR DATABASE-VALIDATED.
-- Isolated staging characterization only; legacy authorization is intentionally preserved.

ALTER TABLE public."bag_requests" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."bag_requests" NO FORCE ROW LEVEL SECURITY;
ALTER TABLE public."orders" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."orders" NO FORCE ROW LEVEL SECURITY;
ALTER TABLE public."rescue_bags" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."rescue_bags" NO FORCE ROW LEVEL SECURITY;
ALTER TABLE public."stores" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."stores" NO FORCE ROW LEVEL SECURITY;
CREATE POLICY "Admin full requests" ON "public"."bag_requests" AS PERMISSIVE FOR ALL TO "authenticated" USING (true) WITH CHECK (true);
CREATE POLICY "Admin full orders" ON "public"."orders" AS PERMISSIVE FOR ALL TO "authenticated" USING (true) WITH CHECK (true);
CREATE POLICY "Admin full bags" ON "public"."rescue_bags" AS PERMISSIVE FOR ALL TO "authenticated" USING (true) WITH CHECK (true);
CREATE POLICY "Public read bags" ON "public"."rescue_bags" AS PERMISSIVE FOR SELECT TO "anon", "authenticated" USING (true);
CREATE POLICY "Admin full stores" ON "public"."stores" AS PERMISSIVE FOR ALL TO "authenticated" USING (true) WITH CHECK (true);
CREATE POLICY "Public read stores" ON "public"."stores" AS PERMISSIVE FOR SELECT TO "anon", "authenticated" USING (true);
-- Preliminary known grants; 35 normalizes complete received table ACLs.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.stores, public.rescue_bags, public.orders, public.bag_requests TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public."get_orders_by_ids"(p_ids uuid[]) TO PUBLIC;
GRANT EXECUTE ON FUNCTION public."get_orders_by_ids"(p_ids uuid[]) TO "anon";
GRANT EXECUTE ON FUNCTION public."get_orders_by_ids"(p_ids uuid[]) TO "authenticated";
GRANT EXECUTE ON FUNCTION public."get_orders_by_ids"(p_ids uuid[]) TO "postgres";
GRANT EXECUTE ON FUNCTION public."get_orders_by_ids"(p_ids uuid[]) TO "service_role";
GRANT EXECUTE ON FUNCTION public."mark_order_pending"(p_order_id uuid) TO PUBLIC;
GRANT EXECUTE ON FUNCTION public."mark_order_pending"(p_order_id uuid) TO "anon";
GRANT EXECUTE ON FUNCTION public."mark_order_pending"(p_order_id uuid) TO "authenticated";
GRANT EXECUTE ON FUNCTION public."mark_order_pending"(p_order_id uuid) TO "postgres";
GRANT EXECUTE ON FUNCTION public."mark_order_pending"(p_order_id uuid) TO "service_role";
GRANT EXECUTE ON FUNCTION public."rate_order"(p_order_id uuid, p_stars integer, p_tags text[]) TO PUBLIC;
GRANT EXECUTE ON FUNCTION public."rate_order"(p_order_id uuid, p_stars integer, p_tags text[]) TO "anon";
GRANT EXECUTE ON FUNCTION public."rate_order"(p_order_id uuid, p_stars integer, p_tags text[]) TO "authenticated";
GRANT EXECUTE ON FUNCTION public."rate_order"(p_order_id uuid, p_stars integer, p_tags text[]) TO "postgres";
GRANT EXECUTE ON FUNCTION public."rate_order"(p_order_id uuid, p_stars integer, p_tags text[]) TO "service_role";
GRANT EXECUTE ON FUNCTION public."release_expired_holds"() TO PUBLIC;
GRANT EXECUTE ON FUNCTION public."release_expired_holds"() TO "anon";
GRANT EXECUTE ON FUNCTION public."release_expired_holds"() TO "authenticated";
GRANT EXECUTE ON FUNCTION public."release_expired_holds"() TO "postgres";
GRANT EXECUTE ON FUNCTION public."release_expired_holds"() TO "service_role";
GRANT EXECUTE ON FUNCTION public."reserve_rescue_bag"(p_bag_id uuid, p_phone text) TO PUBLIC;
GRANT EXECUTE ON FUNCTION public."reserve_rescue_bag"(p_bag_id uuid, p_phone text) TO "anon";
GRANT EXECUTE ON FUNCTION public."reserve_rescue_bag"(p_bag_id uuid, p_phone text) TO "authenticated";
GRANT EXECUTE ON FUNCTION public."reserve_rescue_bag"(p_bag_id uuid, p_phone text) TO "postgres";
GRANT EXECUTE ON FUNCTION public."reserve_rescue_bag"(p_bag_id uuid, p_phone text) TO "service_role";
GRANT EXECUTE ON FUNCTION public."store_deliver_order"(p_order_id uuid, p_slug text, p_pin text) TO PUBLIC;
GRANT EXECUTE ON FUNCTION public."store_deliver_order"(p_order_id uuid, p_slug text, p_pin text) TO "anon";
GRANT EXECUTE ON FUNCTION public."store_deliver_order"(p_order_id uuid, p_slug text, p_pin text) TO "authenticated";
GRANT EXECUTE ON FUNCTION public."store_deliver_order"(p_order_id uuid, p_slug text, p_pin text) TO "postgres";
GRANT EXECUTE ON FUNCTION public."store_deliver_order"(p_order_id uuid, p_slug text, p_pin text) TO "service_role";
GRANT EXECUTE ON FUNCTION public."store_get_dashboard"(p_slug text, p_pin text) TO PUBLIC;
GRANT EXECUTE ON FUNCTION public."store_get_dashboard"(p_slug text, p_pin text) TO "anon";
GRANT EXECUTE ON FUNCTION public."store_get_dashboard"(p_slug text, p_pin text) TO "authenticated";
GRANT EXECUTE ON FUNCTION public."store_get_dashboard"(p_slug text, p_pin text) TO "postgres";
GRANT EXECUTE ON FUNCTION public."store_get_dashboard"(p_slug text, p_pin text) TO "service_role";
GRANT EXECUTE ON FUNCTION public."store_submit_bag_request"(p_slug text, p_pin text, p_title text, p_min_value integer, p_rescue_price integer, p_qty integer, p_allergens text) TO PUBLIC;
GRANT EXECUTE ON FUNCTION public."store_submit_bag_request"(p_slug text, p_pin text, p_title text, p_min_value integer, p_rescue_price integer, p_qty integer, p_allergens text) TO "anon";
GRANT EXECUTE ON FUNCTION public."store_submit_bag_request"(p_slug text, p_pin text, p_title text, p_min_value integer, p_rescue_price integer, p_qty integer, p_allergens text) TO "authenticated";
GRANT EXECUTE ON FUNCTION public."store_submit_bag_request"(p_slug text, p_pin text, p_title text, p_min_value integer, p_rescue_price integer, p_qty integer, p_allergens text) TO "postgres";
GRANT EXECUTE ON FUNCTION public."store_submit_bag_request"(p_slug text, p_pin text, p_title text, p_min_value integer, p_rescue_price integer, p_qty integer, p_allergens text) TO "service_role";
GRANT EXECUTE ON FUNCTION public."store_update_stock"(p_bag_id uuid, p_slug text, p_pin text, p_delta integer) TO PUBLIC;
GRANT EXECUTE ON FUNCTION public."store_update_stock"(p_bag_id uuid, p_slug text, p_pin text, p_delta integer) TO "anon";
GRANT EXECUTE ON FUNCTION public."store_update_stock"(p_bag_id uuid, p_slug text, p_pin text, p_delta integer) TO "authenticated";
GRANT EXECUTE ON FUNCTION public."store_update_stock"(p_bag_id uuid, p_slug text, p_pin text, p_delta integer) TO "postgres";
GRANT EXECUTE ON FUNCTION public."store_update_stock"(p_bag_id uuid, p_slug text, p_pin text, p_delta integer) TO "service_role";


-- COMPONENT: 35-known-table-grants.sql
-- Complete received relation ACLs; preserves UNSAFE legacy privileges.
-- Includes TRUNCATE (not protected by RLS) and PostgreSQL 17 MAINTAIN.
-- Apply only to freshly created reviewed staging tables after platform checks.

REVOKE ALL PRIVILEGES ON TABLE public."bag_requests" FROM PUBLIC, postgres, anon, authenticated, service_role;
GRANT INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLE public."bag_requests" TO "postgres";
GRANT INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLE public."bag_requests" TO "anon";
GRANT INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLE public."bag_requests" TO "authenticated";
GRANT INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLE public."bag_requests" TO "service_role";
REVOKE ALL PRIVILEGES ON TABLE public."orders" FROM PUBLIC, postgres, anon, authenticated, service_role;
GRANT INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLE public."orders" TO "postgres";
GRANT INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLE public."orders" TO "anon";
GRANT INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLE public."orders" TO "authenticated";
GRANT INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLE public."orders" TO "service_role";
REVOKE ALL PRIVILEGES ON TABLE public."rescue_bags" FROM PUBLIC, postgres, anon, authenticated, service_role;
GRANT INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLE public."rescue_bags" TO "postgres";
GRANT INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLE public."rescue_bags" TO "anon";
GRANT INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLE public."rescue_bags" TO "authenticated";
GRANT INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLE public."rescue_bags" TO "service_role";
REVOKE ALL PRIVILEGES ON TABLE public."stores" FROM PUBLIC, postgres, anon, authenticated, service_role;
GRANT INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLE public."stores" TO "postgres";
GRANT INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLE public."stores" TO "anon";
GRANT INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLE public."stores" TO "authenticated";
GRANT INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLE public."stores" TO "service_role";
-- All 57 exported column/index attributes have NULL column ACLs. New columns
-- have no explicit column grants; no column-specific privileges are added.


-- COMPONENT: 40-application-realtime.sql
-- REVIEW CANDIDATE ONLY. Not executed. Provider-managed publications must exist.
-- Only public application membership is added. Realtime internal partitions are
-- managed by Supabase; do not recreate dated message partitions from production.

DO $check$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication WHERE pubname='supabase_realtime'
    AND NOT puballtables AND pubinsert AND pubupdate AND pubdelete AND pubtruncate
    AND NOT pubviaroot
  ) THEN
    RAISE EXCEPTION 'Provider supabase_realtime settings missing or incompatible';
  END IF;
END
$check$;
ALTER PUBLICATION supabase_realtime ADD TABLE public."rescue_bags" ("id", "store_id", "title", "original_price", "min_value", "rescue_price", "stock", "pickup_window", "opens_at", "closes_at", "active_date", "created_at");
ALTER PUBLICATION supabase_realtime ADD TABLE public."bag_requests" ("id", "store_id", "title", "min_value", "rescue_price", "qty", "allergens", "status", "reject_reason", "created_at");
ALTER PUBLICATION supabase_realtime ADD TABLE public."orders" ("id", "pickup_code", "ref_code", "bag_id", "store_id", "customer_phone", "qty", "gross_amount", "merchant_payable", "net_revenue", "status", "hold_until", "settled", "rating", "rating_tags", "created_at");

COMMIT;
