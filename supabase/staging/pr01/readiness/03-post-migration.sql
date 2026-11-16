-- SELECT ONLY; no SET ROLE, RPC invocation, temporary grants or RLS integration.
-- One JSON result preserves all rows despite SQL Editor result-grid limits.
WITH actors(actor) AS (VALUES ('anon'),('authenticated')),
base_tables(t) AS (VALUES ('stores'),('rescue_bags'),('orders'),('bag_requests')),
views(v) AS (VALUES ('catalog_stores'),('catalog_rescue_bags')),
routines AS (
 SELECT p.oid,p.proname,p.prokind,pg_get_function_identity_arguments(p.oid) AS arguments,
   p.prosecdef,pg_get_userbyid(p.proowner) AS owner_role
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='public' AND p.proname IN (
   'get_orders_by_ids','reserve_rescue_bag','mark_order_pending','rate_order',
   'release_expired_holds','store_get_dashboard','store_deliver_order',
   'store_update_stock','store_submit_bag_request'))
SELECT jsonb_build_object(
 'session',jsonb_build_object('database',current_database(),'role',current_user,'timezone',current_setting('TimeZone')),
 'base_table_privileges',(SELECT jsonb_agg(to_jsonb(r)) FROM (
   SELECT a.actor,b.t,p.privilege,has_table_privilege(a.actor,format('public.%I',b.t),p.privilege) AS allowed
   FROM actors a CROSS JOIN base_tables b CROSS JOIN
   (VALUES ('SELECT'),('INSERT'),('UPDATE'),('DELETE'),('TRUNCATE'),('REFERENCES'),('TRIGGER'),('MAINTAIN')) p(privilege)) r),
 'base_column_privileges',(SELECT jsonb_agg(to_jsonb(r)) FROM (
   SELECT a.actor,b.t,p.privilege,has_any_column_privilege(a.actor,format('public.%I',b.t),p.privilege) AS allowed
   FROM actors a CROSS JOIN base_tables b CROSS JOIN
   (VALUES ('SELECT'),('INSERT'),('UPDATE'),('REFERENCES')) p(privilege)) r),
 'catalog_privileges',(SELECT jsonb_agg(to_jsonb(r)) FROM (
   SELECT a.actor,v.v,p.privilege,has_table_privilege(a.actor,format('public.%I',v.v),p.privilege) AS allowed
   FROM actors a CROSS JOIN views v CROSS JOIN
   (VALUES ('SELECT'),('INSERT'),('UPDATE'),('DELETE'),('TRUNCATE'),('REFERENCES'),('TRIGGER'),('MAINTAIN')) p(privilege)) r),
 'catalog_column_write_privileges',(SELECT jsonb_agg(to_jsonb(r)) FROM (
   SELECT a.actor,v.v,p.privilege,has_any_column_privilege(a.actor,format('public.%I',v.v),p.privilege) AS allowed
   FROM actors a CROSS JOIN views v CROSS JOIN (VALUES ('INSERT'),('UPDATE'),('REFERENCES')) p(privilege)) r),
 'catalog_definitions',(SELECT jsonb_agg(to_jsonb(r)) FROM (
   SELECT v.v,c.relkind,pg_get_userbyid(c.relowner) AS owner_role,c.reloptions,
     ARRAY(SELECT a.attname::text FROM pg_attribute a WHERE a.attrelid=c.oid
       AND a.attnum>0 AND NOT a.attisdropped ORDER BY a.attnum) AS columns,
     pg_get_viewdef(c.oid,true) AS definition
   FROM views v JOIN pg_class c ON c.oid=format('public.%I',v.v)::regclass) r),
 'routines',(SELECT jsonb_agg(to_jsonb(r)) FROM routines r),
 'execute_privileges',(SELECT jsonb_agg(to_jsonb(r)) FROM (
   SELECT a.actor,f.proname,f.arguments,has_function_privilege(a.actor,f.oid,'EXECUTE') AS allowed
   FROM actors a CROSS JOIN routines f) r),
 'client_role_checks',(SELECT jsonb_agg(to_jsonb(r)) FROM (
   SELECT a.actor,roles.rolsuper,roles.rolbypassrls,
     has_schema_privilege(a.actor,'public','CREATE') AS can_create,
     pg_has_role(a.actor,'postgres','MEMBER') AS member_postgres,
     pg_has_role(a.actor,'service_role','MEMBER') AS member_service_role
   FROM actors a JOIN pg_roles roles ON roles.rolname=a.actor) r),
 'rls_configuration',(SELECT jsonb_agg(to_jsonb(r)) FROM (
   SELECT b.t,c.relrowsecurity,c.relforcerowsecurity,pg_get_userbyid(c.relowner) AS owner_role,
     (SELECT count(*) FROM pg_policy p WHERE p.polrelid=c.oid) AS policy_count
   FROM base_tables b JOIN pg_class c ON c.oid=format('public.%I',b.t)::regclass) r)
) AS post_migration_inventory;
