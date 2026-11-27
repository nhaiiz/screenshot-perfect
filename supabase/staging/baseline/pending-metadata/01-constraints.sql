-- READ ONLY. Export this SELECT separately. CHECK definitions may contain literals.
SELECT n.nspname AS schema_name,c.relname AS relation_name,
       con.conname,con.contype,con.conkey,con.confkey,
       con.confrelid::regclass AS referenced_relation,
       con.conindid::regclass AS backing_index,
       con.condeferrable,con.condeferred,con.convalidated,
       pg_get_constraintdef(con.oid,true) AS definition
FROM pg_constraint con JOIN pg_namespace n ON n.oid=con.connamespace
LEFT JOIN pg_class c ON c.oid=con.conrelid
WHERE n.nspname='public'
ORDER BY c.relname,con.conname;
