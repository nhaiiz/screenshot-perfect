-- READ ONLY. Only after approved baseline success on VERIFIED staging.
-- Do not call get_orders_by_ids or release_expired_holds: those can write.
SELECT c.relname,c.relrowsecurity,c.relforcerowsecurity,
       pg_get_userbyid(c.relowner) AS owner_role,
       count(a.attnum) AS columns
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
WHERE n.nspname='public' AND c.relname IN ('stores','rescue_bags','orders','bag_requests')
GROUP BY c.oid ORDER BY c.relname;
SELECT c.relname,con.conname,con.contype,con.convalidated,
       pg_get_constraintdef(con.oid,true) AS definition
FROM pg_constraint con JOIN pg_class c ON c.oid=con.conrelid
JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relname IN ('stores','rescue_bags','orders','bag_requests')
ORDER BY c.relname,con.conname;
SELECT tablename,indexname,indexdef FROM pg_indexes WHERE schemaname='public'
AND tablename IN ('stores','rescue_bags','orders','bag_requests') ORDER BY tablename,indexname;
SELECT tablename,policyname,permissive,roles,cmd,qual,with_check FROM pg_policies
WHERE schemaname='public' AND tablename IN ('stores','rescue_bags','orders','bag_requests')
ORDER BY tablename,policyname;
SELECT p.proname,pg_get_function_identity_arguments(p.oid) AS arguments,
       pg_get_userbyid(p.proowner) AS owner_role,p.prosecdef,p.proconfig,
       p.proacl::text AS explicit_acl
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.proname IN (
 'get_orders_by_ids','mark_order_pending','rate_order','release_expired_holds',
 'reserve_rescue_bag','store_deliver_order','store_get_dashboard',
 'store_submit_bag_request','store_update_stock') ORDER BY p.proname;
SELECT c.relname,c.relacl::text AS explicit_acl FROM pg_class c
JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public'
AND c.relname IN ('stores','rescue_bags','orders','bag_requests') ORDER BY c.relname;
SELECT pubname,schemaname,tablename,attnames,rowfilter FROM pg_publication_tables
WHERE pubname='supabase_realtime' AND schemaname='public' ORDER BY tablename;
SELECT 'stores' AS relation_name,count(*) AS rows FROM public.stores
UNION ALL SELECT 'rescue_bags',count(*) FROM public.rescue_bags
UNION ALL SELECT 'orders',count(*) FROM public.orders
UNION ALL SELECT 'bag_requests',count(*) FROM public.bag_requests;
