-- REVIEW CANDIDATE ONLY. NOT EXECUTED OR DATABASE-VALIDATED.
-- Isolated staging characterization only; legacy authorization is intentionally preserved.
BEGIN;
SET LOCAL search_path = public, pg_catalog;

CREATE OR REPLACE FUNCTION public.release_expired_holds()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  r record;
BEGIN
  FOR r IN
    UPDATE public.orders
    SET status = 'cancelled'
    WHERE status = 'hold' AND hold_until <= now()
    RETURNING bag_id, qty
  LOOP
    UPDATE public.rescue_bags SET stock = stock + r.qty WHERE id = r.bag_id;
  END LOOP;
END;
$function$;
ALTER FUNCTION public."release_expired_holds"() OWNER TO postgres;

CREATE OR REPLACE FUNCTION public.get_orders_by_ids(p_ids uuid[])
 RETURNS SETOF orders
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public.release_expired_holds();
  RETURN QUERY SELECT * FROM public.orders WHERE id = ANY(p_ids) ORDER BY created_at DESC;
END;
$function$;
ALTER FUNCTION public."get_orders_by_ids"(p_ids uuid[]) OWNER TO postgres;

CREATE OR REPLACE FUNCTION public.mark_order_pending(p_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_order public.orders%ROWTYPE;
BEGIN
  UPDATE public.orders
  SET status = 'pending', hold_until = null
  WHERE id = p_order_id AND status = 'hold'
  RETURNING * INTO v_order;

  RETURN to_jsonb(v_order);
END;
$function$;
ALTER FUNCTION public."mark_order_pending"(p_order_id uuid) OWNER TO postgres;

CREATE OR REPLACE FUNCTION public.rate_order(p_order_id uuid, p_stars integer, p_tags text[])
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  UPDATE public.orders
  SET rating = p_stars, rating_tags = p_tags
  WHERE id = p_order_id AND status = 'delivered';
  RETURN FOUND;
END;
$function$;
ALTER FUNCTION public."rate_order"(p_order_id uuid, p_stars integer, p_tags text[]) OWNER TO postgres;

CREATE OR REPLACE FUNCTION public.reserve_rescue_bag(p_bag_id uuid, p_phone text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_bag public.rescue_bags%ROWTYPE;
  v_code text;
  v_payable integer;
  v_net integer;
  v_order public.orders%ROWTYPE;
BEGIN
  PERFORM public.release_expired_holds();

  SELECT * INTO v_bag FROM public.rescue_bags WHERE id = p_bag_id FOR UPDATE;
  IF v_bag.id IS NULL OR v_bag.stock <= 0 THEN
    RAISE EXCEPTION 'Túi vừa hết hàng, bạn chọn túi khác nhé!';
  END IF;

  UPDATE public.rescue_bags SET stock = stock - 1 WHERE id = p_bag_id;

  v_code := lpad((floor(random() * 9000) + 1000)::int::text, 4, '0');
  v_payable := round(v_bag.rescue_price * 0.75);
  v_net := v_bag.rescue_price - v_payable;

  INSERT INTO public.orders (
    pickup_code, ref_code, bag_id, store_id, customer_phone,
    qty, gross_amount, merchant_payable, net_revenue, status, hold_until
  ) VALUES (
    v_code, 'GC-' || v_code, p_bag_id, v_bag.store_id, p_phone,
    1, v_bag.rescue_price, v_payable, v_net, 'hold', now() + interval '5 minutes'
  ) RETURNING * INTO v_order;

  RETURN to_jsonb(v_order);
END;
$function$;
ALTER FUNCTION public."reserve_rescue_bag"(p_bag_id uuid, p_phone text) OWNER TO postgres;

CREATE OR REPLACE FUNCTION public.store_deliver_order(p_order_id uuid, p_slug text, p_pin text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_store_id uuid;
BEGIN
  SELECT id INTO v_store_id FROM public.stores WHERE slug = p_slug AND staff_pin = p_pin;
  IF v_store_id IS NULL THEN RAISE EXCEPTION 'Sai mã PIN'; END IF;

  UPDATE public.orders
  SET status = 'delivered'
  WHERE id = p_order_id AND store_id = v_store_id AND status = 'paid';

  RETURN FOUND;
END;
$function$;
ALTER FUNCTION public."store_deliver_order"(p_order_id uuid, p_slug text, p_pin text) OWNER TO postgres;

CREATE OR REPLACE FUNCTION public.store_get_dashboard(p_slug text, p_pin text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_store public.stores%ROWTYPE;
BEGIN
  SELECT * INTO v_store FROM public.stores WHERE slug = p_slug AND staff_pin = p_pin;
  IF v_store.id IS NULL THEN
    RAISE EXCEPTION 'Sai mã PIN cửa hàng';
  END IF;

  RETURN jsonb_build_object(
    'store', to_jsonb(v_store),
    'bags', COALESCE((SELECT jsonb_agg(b ORDER BY b.created_at DESC) FROM public.rescue_bags b WHERE b.store_id = v_store.id AND b.active_date = CURRENT_DATE), '[]'::jsonb),
    'requests', COALESCE((SELECT jsonb_agg(r ORDER BY r.created_at DESC) FROM public.bag_requests r WHERE r.store_id = v_store.id), '[]'::jsonb),
    'orders', COALESCE((SELECT jsonb_agg(o ORDER BY o.created_at DESC) FROM public.orders o WHERE o.store_id = v_store.id AND o.status IN ('paid', 'delivered')), '[]'::jsonb)
  );
END;
$function$;
ALTER FUNCTION public."store_get_dashboard"(p_slug text, p_pin text) OWNER TO postgres;

CREATE OR REPLACE FUNCTION public.store_submit_bag_request(p_slug text, p_pin text, p_title text, p_min_value integer, p_rescue_price integer, p_qty integer, p_allergens text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_store_id uuid;
  v_req public.bag_requests%ROWTYPE;
BEGIN
  SELECT id INTO v_store_id FROM public.stores WHERE slug = p_slug AND staff_pin = p_pin;
  IF v_store_id IS NULL THEN RAISE EXCEPTION 'Sai mã PIN'; END IF;

  INSERT INTO public.bag_requests (store_id, title, min_value, rescue_price, qty, allergens)
  VALUES (v_store_id, p_title, p_min_value, p_rescue_price, p_qty, p_allergens)
  RETURNING * INTO v_req;

  RETURN to_jsonb(v_req);
END;
$function$;
ALTER FUNCTION public."store_submit_bag_request"(p_slug text, p_pin text, p_title text, p_min_value integer, p_rescue_price integer, p_qty integer, p_allergens text) OWNER TO postgres;

CREATE OR REPLACE FUNCTION public.store_update_stock(p_bag_id uuid, p_slug text, p_pin text, p_delta integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_store_id uuid;
  v_new_stock integer;
BEGIN
  SELECT id INTO v_store_id FROM public.stores WHERE slug = p_slug AND staff_pin = p_pin;
  IF v_store_id IS NULL THEN RAISE EXCEPTION 'Sai mã PIN'; END IF;

  UPDATE public.rescue_bags
  SET stock = greatest(0, stock + p_delta)
  WHERE id = p_bag_id AND store_id = v_store_id
  RETURNING stock INTO v_new_stock;

  RETURN v_new_stock;
END;
$function$;
ALTER FUNCTION public."store_update_stock"(p_bag_id uuid, p_slug text, p_pin text, p_delta integer) OWNER TO postgres;

COMMIT;
