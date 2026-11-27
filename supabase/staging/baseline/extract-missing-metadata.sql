-- READ-ONLY CATALOG EXTRACTION. NOT EXECUTED BY TASK08B.1.
-- Run individual numbered SELECTs only after operator review/authorization.
-- Never select business rows. Exports may reveal internal names.
-- WARNING: defaults, CHECK/index/policy/view/trigger expressions and function
-- bodies may contain sensitive literals. Review privately before exporting.
-- Redacted definitions are not executable baseline source.

-- 01: Server and schema inventory; classification needs operator review.
SELECT current_setting('server_version') AS postgres_version;
SELECT nspname AS schema_name, pg_get_userbyid(nspowner) AS owner_role
FROM pg_namespace
WHERE nspname NOT LIKE 'pg_%' AND nspname <> 'information_schema'
ORDER BY nspname;

-- 02: Actual relations, owners, partition bounds, FORCE RLS and options.
SELECT c.oid AS relation_oid, n.nspname AS schema_name, c.relname,
       c.relkind, pg_get_userbyid(c.relowner) AS owner_role,
       c.relrowsecurity, c.relforcerowsecurity, c.relispartition,
       pg_get_expr(c.relpartbound, c.oid) AS partition_bound,
       c.reloptions, c.relreplident,
       i.inhparent::regclass AS parent_relation
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
LEFT JOIN pg_inherits i ON i.inhrelid = c.oid
WHERE n.nspname = 'public' AND c.relkind IN ('r','p','v','m','S','f')
ORDER BY c.relname;

-- 03: REVIEW LITERALS: every column/default/generated expression.
SELECT c.relname AS relation_name, a.attnum, a.attname,
       format_type(a.atttypid, a.atttypmod) AS data_type,
       a.attnotnull, a.attidentity, a.attgenerated,
       pg_get_expr(d.adbin, d.adrelid) AS default_or_generated_expression,
       coll.collname AS collation_name
FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
LEFT JOIN pg_collation coll ON coll.oid = a.attcollation
WHERE n.nspname = 'public' AND c.relkind IN ('r','p','v','m','f')
  AND a.attnum > 0 AND NOT a.attisdropped
ORDER BY c.relname, a.attnum;

-- 04: REVIEW LITERALS: constraints and indexes, including referenced objects.
SELECT n.nspname, con.conrelid::regclass AS relation_name, con.conname,
       con.contype, con.condeferrable, con.condeferred, con.convalidated,
       pg_get_constraintdef(con.oid, true) AS definition
FROM pg_constraint con JOIN pg_namespace n ON n.oid = con.connamespace
WHERE n.nspname = 'public' ORDER BY relation_name, con.conname;
SELECT t.relname AS table_name, ix.relname AS index_name,
       i.indisvalid, i.indisready, pg_get_indexdef(i.indexrelid) AS definition
FROM pg_index i JOIN pg_class t ON t.oid = i.indrelid
JOIN pg_namespace n ON n.oid = t.relnamespace
JOIN pg_class ix ON ix.oid = i.indexrelid
WHERE n.nspname = 'public' ORDER BY t.relname, ix.relname;

-- 05: REVIEW LITERALS: all policies, not just the known ALL policies.
SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
FROM pg_policies WHERE schemaname IN ('public','auth','storage')
ORDER BY schemaname, tablename, policyname;

-- 06: Complete ACLs (role names only; never passwords).
SELECT n.nspname, c.relname, c.relkind,
       pg_get_userbyid(x.grantor) AS grantor,
       CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(x.grantee) END AS grantee,
       x.privilege_type, x.is_grantable
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl,
  acldefault(CASE WHEN c.relkind='S' THEN 'S'::"char" ELSE 'r'::"char" END, c.relowner))) x
WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','S','f')
ORDER BY c.relname, grantee, x.privilege_type;
SELECT c.relname, a.attname,
       CASE WHEN x.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(x.grantee) END AS grantee,
       x.privilege_type, x.is_grantable
FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid
JOIN pg_namespace n ON n.oid=c.relnamespace
CROSS JOIN LATERAL aclexplode(a.attacl) x
WHERE n.nspname='public' AND a.attnum>0 AND NOT a.attisdropped
ORDER BY c.relname,a.attnum,grantee;
SELECT n.nspname, pg_get_userbyid(n.nspowner) AS owner_role,
       CASE WHEN x.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(x.grantee) END AS grantee,
       x.privilege_type,x.is_grantable
FROM pg_namespace n
CROSS JOIN LATERAL aclexplode(COALESCE(n.nspacl,acldefault('n'::"char",n.nspowner))) x
WHERE n.nspname='public';
SELECT pg_get_userbyid(d.defaclrole) AS creating_role,
       COALESCE(n.nspname,'(global)') AS schema_scope,d.defaclobjtype,
       CASE WHEN x.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(x.grantee) END AS grantee,
       x.privilege_type,x.is_grantable
FROM pg_default_acl d LEFT JOIN pg_namespace n ON n.oid=d.defaclnamespace
CROSS JOIN LATERAL aclexplode(d.defaclacl) x
WHERE d.defaclnamespace=0 OR n.nspname='public';
SELECT rolname,rolsuper,rolinherit,rolcanlogin,rolbypassrls FROM pg_roles ORDER BY rolname;
SELECT parent.rolname AS granted_role,member.rolname AS member_role,m.admin_option
FROM pg_auth_members m JOIN pg_roles parent ON parent.oid=m.roleid
JOIN pg_roles member ON member.oid=m.member ORDER BY parent.rolname,member.rolname;

-- 07: RPC/helper signatures and security metadata, without function source.
-- Includes all public functions so dependencies outside the 8 RPCs aren't omitted.
SELECT p.oid AS function_oid,p.proname,p.prokind,
       pg_get_function_identity_arguments(p.oid) AS identity_arguments,
       pg_get_function_result(p.oid) AS return_type,
       pg_get_userbyid(p.proowner) AS owner_role,l.lanname,
       p.prosecdef,p.provolatile,p.proisstrict,p.proparallel,
       ARRAY(SELECT cfg FROM unnest(p.proconfig) cfg WHERE cfg LIKE 'search_path=%') AS search_path
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
JOIN pg_language l ON l.oid=p.prolang
WHERE n.nspname='public' AND p.prokind IN ('f','p')
ORDER BY p.proname,identity_arguments;
SELECT p.proname,pg_get_function_identity_arguments(p.oid) AS identity_arguments,
       CASE WHEN x.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(x.grantee) END AS grantee,
       x.privilege_type,x.is_grantable
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl,acldefault('f'::"char",p.proowner))) x
WHERE n.nspname='public' AND p.prokind IN ('f','p')
ORDER BY p.proname,identity_arguments,grantee;

-- 08: SEPARATE PRIVATE REVIEW: full definitions may embed credentials/PII.
-- Do not export raw results before manual inspection. Includes argument defaults.
SELECT p.proname,pg_get_function_identity_arguments(p.oid) AS identity_arguments,
       pg_get_functiondef(p.oid) AS definition
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.prokind IN ('f','p')
ORDER BY p.proname,identity_arguments;

-- 09: SEPARATE PRIVATE REVIEW: custom triggers, including auth/storage hooks.
SELECT n.nspname,c.relname,t.tgname,t.tgenabled,
       pg_get_triggerdef(t.oid,true) AS trigger_definition,
       pg_get_functiondef(t.tgfoid) AS function_definition
FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE NOT t.tgisinternal AND n.nspname IN ('public','auth','storage')
ORDER BY n.nspname,c.relname,t.tgname;
SELECT c.relname,c.reloptions,pg_get_viewdef(c.oid,true) AS definition
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relkind IN ('v','m') ORDER BY c.relname;

-- 10: Extensions, enum/domain definitions and sequence settings.
SELECT e.extname,e.extversion,n.nspname AS installed_schema
FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace ORDER BY e.extname;
SELECT t.typname,e.enumsortorder,e.enumlabel
FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace
JOIN pg_enum e ON e.enumtypid=t.oid
WHERE n.nspname='public' ORDER BY t.typname,e.enumsortorder;
SELECT t.typname,format_type(t.typbasetype,t.typtypmod) AS base_type,
       t.typnotnull,t.typdefault
FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace
WHERE n.nspname='public' AND t.typtype='d' ORDER BY t.typname;
SELECT c.relname,format_type(s.seqtypid,NULL) AS sequence_type,
       s.seqstart,s.seqincrement,s.seqmax,s.seqmin,s.seqcache,s.seqcycle,
       d.refobjid::regclass AS owned_relation,d.refobjsubid AS owned_column_number
FROM pg_sequence s JOIN pg_class c ON c.oid=s.seqrelid
JOIN pg_namespace n ON n.oid=c.relnamespace
LEFT JOIN pg_depend d ON d.classid='pg_class'::regclass AND d.objid=c.oid
 AND d.refclassid='pg_class'::regclass AND d.deptype IN ('a','i')
WHERE n.nspname='public' ORDER BY c.relname;

-- 11: Realtime and history presence only; no business rows or history statements.
SELECT pubname,puballtables,pubinsert,pubupdate,pubdelete,pubtruncate
FROM pg_publication ORDER BY pubname;
SELECT pubname,schemaname,tablename FROM pg_publication_tables ORDER BY pubname,schemaname,tablename;
SELECT to_regclass('supabase_migrations.schema_migrations') AS migration_history_relation;
-- If non-NULL, first inspect columns, then request a version-only export separately.
SELECT column_name,data_type FROM information_schema.columns
WHERE table_schema='supabase_migrations' AND table_name='schema_migrations'
ORDER BY ordinal_position;

-- 12: Extension membership, to distinguish application vs managed objects.
SELECT e.extname,pg_describe_object(d.classid,d.objid,d.objsubid) AS member_object
FROM pg_depend d JOIN pg_extension e ON e.oid=d.refobjid
WHERE d.refclassid='pg_extension'::regclass AND d.deptype='e'
ORDER BY e.extname,member_object;
