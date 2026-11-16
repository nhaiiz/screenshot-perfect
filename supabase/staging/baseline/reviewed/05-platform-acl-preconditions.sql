-- Provider ACL PRECONDITIONS ONLY. Does not change schemas or managed roles.
-- Refuse incompatible staging instead of rewriting platform ownership/defaults.
BEGIN;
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
COMMIT;
