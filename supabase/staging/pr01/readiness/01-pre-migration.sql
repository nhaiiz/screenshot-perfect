-- SELECT ONLY. Verified staging only; execution requires separate read approval.
-- Context is not cryptographic project identity. No tokens/credentials returned.
SELECT jsonb_build_object(
 'session',jsonb_build_object('database',current_database(),'role',current_user,
   'session_role',session_user,'version',current_setting('server_version'),
   'timezone',current_setting('TimeZone'),'read_only',current_setting('transaction_read_only')),
 'roles',(SELECT jsonb_agg(to_jsonb(r)) FROM (
   SELECT rolname,rolsuper,rolinherit,rolbypassrls FROM pg_roles
   WHERE rolname IN ('postgres','anon','authenticated','service_role') ORDER BY rolname) r),
 'memberships',(SELECT jsonb_agg(to_jsonb(r)) FROM (
   SELECT parent.rolname AS granted_role,member.rolname AS member_role,m.admin_option
   FROM pg_auth_members m JOIN pg_roles parent ON parent.oid=m.roleid
   JOIN pg_roles member ON member.oid=m.member ORDER BY parent.rolname,member.rolname) r),
 'client_role_checks',(SELECT jsonb_agg(to_jsonb(r)) FROM (
   SELECT a.actor,has_schema_privilege(a.actor,'public','CREATE') AS can_create,
     has_schema_privilege(a.actor,'public','USAGE') AS can_use,
     pg_has_role(a.actor,'postgres','MEMBER') AS member_postgres,
     pg_has_role(a.actor,'service_role','MEMBER') AS member_service_role
   FROM (VALUES ('anon'),('authenticated')) a(actor)) r),
 'relations',(SELECT jsonb_agg(to_jsonb(r)) FROM (
   SELECT c.relname,c.relkind,pg_get_userbyid(c.relowner) AS owner_role,
     c.relrowsecurity,c.relforcerowsecurity,c.relacl::text AS acl
   FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='public' ORDER BY c.relname) r),
 'policies',(SELECT jsonb_agg(to_jsonb(r)) FROM (
   SELECT tablename,policyname,permissive,roles,cmd,qual,with_check FROM pg_policies
   WHERE schemaname='public' ORDER BY tablename,policyname) r),
 'routines',(SELECT jsonb_agg(to_jsonb(r)) FROM (
   SELECT p.proname,p.prokind,pg_get_function_identity_arguments(p.oid) AS arguments,
     pg_get_userbyid(p.proowner) AS owner_role,p.prosecdef,p.proconfig,p.proacl::text AS acl
   FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname='public' ORDER BY p.proname,arguments) r),
 'public_schema_acl',(SELECT nspacl::text FROM pg_namespace WHERE nspname='public')
) AS pre_migration_inventory;
