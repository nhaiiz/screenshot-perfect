-- READ ONLY. Publication expressions may contain literals; review before sharing.
SELECT jsonb_build_object(
 'server_version',current_setting('server_version'),
 'publications',(SELECT jsonb_agg(to_jsonb(p)) FROM pg_publication p),
 'publication_tables',(SELECT jsonb_agg(to_jsonb(t)) FROM pg_publication_tables t),
 'public_enums',(SELECT jsonb_agg(to_jsonb(q)) FROM (
   SELECT t.typname,e.enumsortorder,e.enumlabel FROM pg_type t
   JOIN pg_namespace n ON n.oid=t.typnamespace JOIN pg_enum e ON e.enumtypid=t.oid
   WHERE n.nspname='public' ORDER BY t.typname,e.enumsortorder
 ) q)
) AS platform_inventory;
