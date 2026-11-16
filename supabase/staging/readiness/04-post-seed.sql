-- READ ONLY. Verified staging only, immediately after separately approved seed.
-- Counts/status only: no PIN, pickup codes, phone or raw order data returned.
SELECT 'stores' AS relation_name,count(*) AS rows FROM public.stores
UNION ALL SELECT 'rescue_bags',count(*) FROM public.rescue_bags
UNION ALL SELECT 'orders',count(*) FROM public.orders
UNION ALL SELECT 'bag_requests',count(*) FROM public.bag_requests;
SELECT status,count(*) AS rows FROM public.orders GROUP BY status ORDER BY status;
SELECT status,count(*) AS rows FROM public.bag_requests GROUP BY status ORDER BY status;
SELECT count(*) FILTER (WHERE stock<0) AS negative_stock FROM public.rescue_bags;
SELECT count(*) AS inconsistent_order_store FROM public.orders o
JOIN public.rescue_bags b ON b.id=o.bag_id WHERE o.store_id<>b.store_id;
SELECT count(*) FILTER (WHERE gross_amount<>merchant_payable+net_revenue) AS amount_mismatches
FROM public.orders;
