-- REVIEW CANDIDATE ONLY. Not executed. Apply after 10, before functions.
BEGIN;
SET LOCAL search_path = public, pg_catalog;
ALTER TABLE public."bag_requests" ADD CONSTRAINT "bag_requests_pkey" PRIMARY KEY USING INDEX "bag_requests_pkey";
ALTER TABLE public."orders" ADD CONSTRAINT "orders_pkey" PRIMARY KEY USING INDEX "orders_pkey";
ALTER TABLE public."rescue_bags" ADD CONSTRAINT "rescue_bags_pkey" PRIMARY KEY USING INDEX "rescue_bags_pkey";
ALTER TABLE public."stores" ADD CONSTRAINT "stores_pkey" PRIMARY KEY USING INDEX "stores_pkey";
ALTER TABLE public."stores" ADD CONSTRAINT "stores_slug_key" UNIQUE USING INDEX "stores_slug_key";
ALTER TABLE public."bag_requests" ADD CONSTRAINT "bag_requests_store_id_fkey" FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE CASCADE;
ALTER TABLE public."orders" ADD CONSTRAINT "orders_bag_id_fkey" FOREIGN KEY (bag_id) REFERENCES rescue_bags(id);
ALTER TABLE public."orders" ADD CONSTRAINT "orders_store_id_fkey" FOREIGN KEY (store_id) REFERENCES stores(id);
ALTER TABLE public."rescue_bags" ADD CONSTRAINT "rescue_bags_store_id_fkey" FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE CASCADE;
COMMIT;
