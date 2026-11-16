-- REVIEW CANDIDATE ONLY. Not executed. Provider-managed publications must exist.
-- Only public application membership is added. Realtime internal partitions are
-- managed by Supabase; do not recreate dated message partitions from production.
BEGIN;
DO $check$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication WHERE pubname='supabase_realtime'
    AND NOT puballtables AND pubinsert AND pubupdate AND pubdelete AND pubtruncate
    AND NOT pubviaroot
  ) THEN
    RAISE EXCEPTION 'Provider supabase_realtime settings missing or incompatible';
  END IF;
END
$check$;
ALTER PUBLICATION supabase_realtime ADD TABLE public."rescue_bags" ("id", "store_id", "title", "original_price", "min_value", "rescue_price", "stock", "pickup_window", "opens_at", "closes_at", "active_date", "created_at");
ALTER PUBLICATION supabase_realtime ADD TABLE public."bag_requests" ("id", "store_id", "title", "min_value", "rescue_price", "qty", "allergens", "status", "reject_reason", "created_at");
ALTER PUBLICATION supabase_realtime ADD TABLE public."orders" ("id", "pickup_code", "ref_code", "bag_id", "store_id", "customer_phone", "qty", "gross_amount", "merchant_payable", "net_revenue", "status", "hold_until", "settled", "rating", "rating_tags", "created_at");
COMMIT;
