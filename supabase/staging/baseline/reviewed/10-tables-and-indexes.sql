-- REVIEW CANDIDATE ONLY. NOT EXECUTED OR DATABASE-VALIDATED.
-- Isolated staging characterization only; legacy authorization is intentionally preserved.
BEGIN;

CREATE TABLE public."stores" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "slug" text NOT NULL,
  "name" text NOT NULL,
  "category" text NOT NULL,
  "distance_km" numeric(3,1) DEFAULT 0.8 NOT NULL,
  "address" text NOT NULL,
  "emoji" text DEFAULT '🛍️'::text NOT NULL,
  "allergens" text DEFAULT ''::text NOT NULL,
  "trust_badge" text DEFAULT 'Chế biến trong ngày'::text NOT NULL,
  "rating" numeric(2,1) DEFAULT 4.8 NOT NULL,
  "review_count" integer DEFAULT 15 NOT NULL,
  "bank_info" text DEFAULT ''::text,
  "staff_pin" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now()
);
ALTER TABLE public."stores" OWNER TO postgres;

CREATE TABLE public."rescue_bags" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "store_id" uuid NOT NULL,
  "title" text NOT NULL,
  "original_price" integer NOT NULL,
  "min_value" integer NOT NULL,
  "rescue_price" integer NOT NULL,
  "stock" integer DEFAULT 0 NOT NULL,
  "pickup_window" text DEFAULT '19:30 – 21:00'::text NOT NULL,
  "opens_at" timestamp with time zone DEFAULT now() NOT NULL,
  "closes_at" timestamp with time zone DEFAULT (now() + '04:00:00'::interval) NOT NULL,
  "active_date" date DEFAULT CURRENT_DATE NOT NULL,
  "created_at" timestamp with time zone DEFAULT now()
);
ALTER TABLE public."rescue_bags" OWNER TO postgres;

CREATE TABLE public."bag_requests" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "store_id" uuid NOT NULL,
  "title" text NOT NULL,
  "min_value" integer NOT NULL,
  "rescue_price" integer NOT NULL,
  "qty" integer NOT NULL,
  "allergens" text DEFAULT ''::text NOT NULL,
  "status" text DEFAULT 'pending'::text NOT NULL,
  "reject_reason" text,
  "created_at" timestamp with time zone DEFAULT now()
);
ALTER TABLE public."bag_requests" OWNER TO postgres;

CREATE TABLE public."orders" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "pickup_code" text NOT NULL,
  "ref_code" text NOT NULL,
  "bag_id" uuid NOT NULL,
  "store_id" uuid NOT NULL,
  "customer_phone" text NOT NULL,
  "qty" integer DEFAULT 1 NOT NULL,
  "gross_amount" integer NOT NULL,
  "merchant_payable" integer NOT NULL,
  "net_revenue" integer NOT NULL,
  "status" text DEFAULT 'hold'::text NOT NULL,
  "hold_until" timestamp with time zone,
  "settled" boolean DEFAULT false NOT NULL,
  "rating" integer,
  "rating_tags" text[] DEFAULT '{}'::text[],
  "created_at" timestamp with time zone DEFAULT now()
);
ALTER TABLE public."orders" OWNER TO postgres;

-- Exact PK/UNIQUE bindings and FKs are applied by 15-constraints.sql.
CREATE UNIQUE INDEX bag_requests_pkey ON public.bag_requests USING btree (id);
CREATE UNIQUE INDEX orders_pkey ON public.orders USING btree (id);
CREATE UNIQUE INDEX rescue_bags_pkey ON public.rescue_bags USING btree (id);
CREATE UNIQUE INDEX stores_pkey ON public.stores USING btree (id);
CREATE UNIQUE INDEX stores_slug_key ON public.stores USING btree (slug);
COMMIT;
