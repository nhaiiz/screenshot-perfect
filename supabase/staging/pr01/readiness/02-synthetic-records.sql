-- SELECT ONLY. Run on VERIFIED synthetic staging immediately before AND after PR01.
-- Same UTC session timezone required. Counts and deterministic SHA-256 digests only;
-- no raw PIN/contact/payment values returned. Hashes are not anonymization.
SELECT 'stores' AS table_name,count(*) AS rows,
 encode(sha256(convert_to(COALESCE(string_agg(to_jsonb(t)::text,E'\n' ORDER BY id),''),'UTF8')),'hex') AS row_digest
FROM public.stores t
UNION ALL
SELECT 'rescue_bags',count(*),
 encode(sha256(convert_to(COALESCE(string_agg(to_jsonb(t)::text,E'\n' ORDER BY id),''),'UTF8')),'hex')
FROM public.rescue_bags t
UNION ALL
SELECT 'orders',count(*),
 encode(sha256(convert_to(COALESCE(string_agg(to_jsonb(t)::text,E'\n' ORDER BY id),''),'UTF8')),'hex')
FROM public.orders t
UNION ALL
SELECT 'bag_requests',count(*),
 encode(sha256(convert_to(COALESCE(string_agg(to_jsonb(t)::text,E'\n' ORDER BY id),''),'UTF8')),'hex')
FROM public.bag_requests t;
