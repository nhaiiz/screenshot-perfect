-- SELECT ONLY. Prepare now; operator must separately authorize remote execution.
-- Expected values copied from the UNCHANGED baseline precondition, not guessed.
WITH expected AS (
 SELECT $acl${"schemas":[{"nspname":"extensions","owner_role":"postgres","explicit_acl":"{postgres=UC/postgres,anon=U/postgres,authenticated=U/postgres,service_role=U/postgres,dashboard_user=UC/postgres}","effective_base_acl":"{postgres=UC/postgres,anon=U/postgres,authenticated=U/postgres,service_role=U/postgres,dashboard_user=UC/postgres}"},{"nspname":"public","owner_role":"pg_database_owner","explicit_acl":"{pg_database_owner=UC/pg_database_owner,=U/pg_database_owner,postgres=U/pg_database_owner,anon=U/pg_database_owner,authenticated=U/pg_database_owner,service_role=U/pg_database_owner}","effective_base_acl":"{pg_database_owner=UC/pg_database_owner,=U/pg_database_owner,postgres=U/pg_database_owner,anon=U/pg_database_owner,authenticated=U/pg_database_owner,service_role=U/pg_database_owner}"}],"defaults":[{"acl":"{postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}","schema_scope":"public","creating_role":"postgres","defaclobjtype":"r"},{"acl":"{postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}","schema_scope":"public","creating_role":"postgres","defaclobjtype":"f"},{"acl":"{postgres=rwU/postgres,anon=rwU/postgres,authenticated=rwU/postgres,service_role=rwU/postgres}","schema_scope":"public","creating_role":"postgres","defaclobjtype":"S"},{"acl":"{postgres=rwU/supabase_admin,anon=rwU/supabase_admin,authenticated=rwU/supabase_admin,service_role=rwU/supabase_admin}","schema_scope":"public","creating_role":"supabase_admin","defaclobjtype":"S"},{"acl":"{postgres=arwdDxtm/supabase_admin,anon=arwdDxtm/supabase_admin,authenticated=arwdDxtm/supabase_admin,service_role=arwdDxtm/supabase_admin}","schema_scope":"public","creating_role":"supabase_admin","defaclobjtype":"r"},{"acl":"{postgres=X/supabase_admin,anon=X/supabase_admin,authenticated=X/supabase_admin,service_role=X/supabase_admin}","schema_scope":"public","creating_role":"supabase_admin","defaclobjtype":"f"}]}$acl$::jsonb AS doc
), schema_checks AS (
 SELECT 'schema:'||(r->>'nspname') AS check_name,
   pg_get_userbyid(n.nspowner) IS NOT DISTINCT FROM r->>'owner_role'
   AND ARRAY(SELECT a::text FROM unnest(COALESCE(n.nspacl,acldefault('n'::"char",n.nspowner))) a ORDER BY a::text)
       IS NOT DISTINCT FROM ARRAY(SELECT a::text FROM unnest((r->>'effective_base_acl')::aclitem[]) a ORDER BY a::text) AS passes
 FROM expected CROSS JOIN LATERAL jsonb_array_elements(doc->'schemas') r
 LEFT JOIN pg_namespace n ON n.nspname=r->>'nspname'
), default_checks AS (
 SELECT 'default:'||(r->>'creating_role')||':'||(r->>'defaclobjtype') AS check_name,
   ARRAY(SELECT a::text FROM unnest(d.defaclacl) a ORDER BY a::text)
     IS NOT DISTINCT FROM ARRAY(SELECT a::text FROM unnest((r->>'acl')::aclitem[]) a ORDER BY a::text) AS passes
 FROM expected CROSS JOIN LATERAL jsonb_array_elements(doc->'defaults') r
 LEFT JOIN pg_roles roles ON roles.rolname=r->>'creating_role'
 LEFT JOIN pg_namespace n ON n.nspname=r->>'schema_scope'
 LEFT JOIN pg_default_acl d ON d.defaclrole=roles.oid
   AND d.defaclnamespace=COALESCE(n.oid,0)
   AND d.defaclobjtype::text=r->>'defaclobjtype'
)
SELECT * FROM schema_checks UNION ALL SELECT * FROM default_checks
UNION ALL SELECT 'default-inventory-count',
 (SELECT count(*) FROM pg_default_acl WHERE defaclnamespace=0 OR defaclnamespace='public'::regnamespace::oid)=6
UNION ALL SELECT 'postgres-major-17',current_setting('server_version_num')::integer/10000=17
UNION ALL SELECT 'core-uuid-present',to_regprocedure('pg_catalog.gen_random_uuid()') IS NOT NULL
UNION ALL SELECT 'fresh-application-relations',NOT EXISTS(
 SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='public' AND c.relname IN ('stores','rescue_bags','orders','bag_requests'))
UNION ALL SELECT 'publication-settings',EXISTS(
 SELECT 1 FROM pg_publication WHERE pubname='supabase_realtime' AND NOT puballtables
 AND pubinsert AND pubupdate AND pubdelete AND pubtruncate AND NOT pubviaroot)
ORDER BY check_name;
