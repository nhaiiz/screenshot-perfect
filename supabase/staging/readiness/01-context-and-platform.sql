-- READ ONLY; run each SELECT separately after identity/remote-read approval.
-- These values do NOT prove project ref. Never select JWT claims/credentials.
SELECT current_database() AS database_name, current_user AS executing_role,
       session_user AS session_role, current_setting('server_version') AS postgres_version,
       current_setting('TimeZone') AS timezone,
       current_setting('transaction_read_only') AS transaction_read_only;
SELECT rolname,rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user;
SELECT nspname,pg_get_userbyid(nspowner) AS owner_role,
       has_schema_privilege(current_user,nspname,'USAGE') AS can_use,
       has_schema_privilege(current_user,nspname,'CREATE') AS can_create
FROM pg_namespace WHERE nspname IN ('public','extensions','auth','storage','realtime') ORDER BY nspname;
SELECT n.nspname,c.relname,c.relkind,pg_get_userbyid(c.relowner) AS owner_role
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f','S') ORDER BY c.relname;
SELECT n.nspname,p.proname,pg_get_function_identity_arguments(p.oid) AS arguments
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.proname IN (
 'get_orders_by_ids','mark_order_pending','rate_order','release_expired_holds',
 'reserve_rescue_bag','store_deliver_order','store_get_dashboard',
 'store_submit_bag_request','store_update_stock') ORDER BY p.proname;
SELECT e.extname,e.extversion,n.nspname AS installed_schema
FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace ORDER BY e.extname;
SELECT pubname,pg_get_userbyid(pubowner) AS owner_role,puballtables,
       pubinsert,pubupdate,pubdelete,pubtruncate,pubviaroot,
       pg_has_role(current_user::regrole::oid,pubowner,'USAGE') AS has_owner_role_privileges
FROM pg_publication ORDER BY pubname;
SELECT pubname,schemaname,tablename,attnames,rowfilter
FROM pg_publication_tables ORDER BY pubname,schemaname,tablename;
