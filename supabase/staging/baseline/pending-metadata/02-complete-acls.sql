-- READ ONLY. One JSON result prevents losing earlier SELECT result grids.
-- ACLs contain role names, not passwords. Review internal identifiers before sharing.
SELECT jsonb_build_object(
 'relations',(SELECT jsonb_agg(to_jsonb(q)) FROM (
   SELECT n.nspname,c.relname,c.relkind,pg_get_userbyid(c.relowner) AS owner_role,
          c.relacl::text AS explicit_acl,
          COALESCE(c.relacl,acldefault(CASE WHEN c.relkind='S' THEN 'S'::"char" ELSE 'r'::"char" END,c.relowner))::text AS effective_base_acl
   FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','S','f') ORDER BY c.relname
 ) q),
 'columns',(SELECT jsonb_agg(to_jsonb(q)) FROM (
   SELECT c.relname,a.attname,a.attacl::text AS explicit_acl
   FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid
   JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='public' AND a.attnum>0 AND NOT a.attisdropped ORDER BY c.relname,a.attnum
 ) q),
 'schemas',(SELECT jsonb_agg(to_jsonb(q)) FROM (
   SELECT nspname,pg_get_userbyid(nspowner) AS owner_role,nspacl::text AS explicit_acl,
          COALESCE(nspacl,acldefault('n'::"char",nspowner))::text AS effective_base_acl
   FROM pg_namespace WHERE nspname IN ('public','extensions') ORDER BY nspname
 ) q),
 'defaults',(SELECT jsonb_agg(to_jsonb(q)) FROM (
   SELECT pg_get_userbyid(d.defaclrole) AS creating_role,
          COALESCE(n.nspname,'(global)') AS schema_scope,d.defaclobjtype,d.defaclacl::text AS acl
   FROM pg_default_acl d LEFT JOIN pg_namespace n ON n.oid=d.defaclnamespace
   WHERE d.defaclnamespace=0 OR n.nspname='public'
 ) q)
) AS acl_inventory;
