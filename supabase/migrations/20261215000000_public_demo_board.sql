-- Public, no-login demo of the dashboard (quickwaiterz.com/demo).
--
-- A prospect opens /demo, scans the demo cafe's table QR with their phone,
-- orders like a real customer, and watches the order land on the demo
-- dashboard, where they can move it along and mark it paid.
--
-- The demo cafe is the existing 'mellbrew' business. Everything below is
-- fenced to it:
--   * only its orders from the last 3 hours, never cancelled ones
--   * customer names trimmed; phone numbers and notes are never returned
--   * status / payment changes only on those same recent demo orders,
--     with a shared rate limit so the board can't be flooded
-- No other business can be read or changed through these functions, and no
-- table grants or policies change.

-- 1. The one business the demo may touch. Internal only.
CREATE OR REPLACE FUNCTION public.demo_business_id()
RETURNS UUID
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT id FROM public.businesses WHERE slug = 'mellbrew' AND is_active LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.demo_business_id() FROM PUBLIC, anon, authenticated;

-- 2. Everything the demo dashboard shows: cafe name, table QR ids (already
--    printed on its tables, so not secret) and recent orders.
CREATE OR REPLACE FUNCTION public.get_demo_board()
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_biz UUID := public.demo_business_id();
BEGIN
  IF v_biz IS NULL THEN RETURN NULL; END IF;
  RETURN jsonb_build_object(
    'business', (SELECT jsonb_build_object('name', b.name, 'slug', b.slug) FROM public.businesses b WHERE b.id = v_biz),
    'tables', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', q.id, 'table_number', q.table_number, 'label', q.label) ORDER BY q.created_at)
      FROM public.qr_codes q WHERE q.business_id = v_biz AND q.is_active
    ), '[]'::jsonb),
    'orders', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', o.id,
        'token_number', o.token_number,
        'status', o.status,
        'customer_name', left(o.customer_name, 24),
        'table_number', o.table_number,
        'order_type', o.order_type,
        'total_amount', o.total_amount,
        'created_at', o.created_at,
        'payment_status', o.payment_status,
        'payment_method', o.payment_method,
        'bill_requested_at', o.bill_requested_at,
        'payment_claimed_at', o.payment_claimed_at,
        'order_items', COALESCE((
          SELECT jsonb_agg(jsonb_build_object(
            'name', i.name, 'quantity', i.quantity, 'price', i.price,
            'added_by_name', left(i.added_by_name, 24), 'created_at', i.created_at
          ) ORDER BY i.created_at)
          FROM public.order_items i WHERE i.order_id = o.id
        ), '[]'::jsonb)
      ) ORDER BY o.created_at)
      FROM public.orders o
      WHERE o.business_id = v_biz
        AND o.created_at > now() - interval '3 hours'
        AND o.status <> 'cancelled'
    ), '[]'::jsonb)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.get_demo_board() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_demo_board() TO anon, authenticated;

-- 3. Move a demo order along the board (Start -> Ready -> Served).
CREATE OR REPLACE FUNCTION public.demo_set_order_status(p_order_id UUID, p_status TEXT)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_biz UUID := public.demo_business_id();
  o public.orders%ROWTYPE;
BEGIN
  IF p_status IS NULL OR p_status NOT IN ('preparing', 'ready', 'completed') THEN
    RAISE EXCEPTION 'Unsupported status';
  END IF;
  SELECT * INTO o FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR v_biz IS NULL OR o.business_id <> v_biz
     OR o.created_at <= now() - interval '3 hours' OR o.status = 'cancelled' THEN
    RAISE EXCEPTION 'Order not found';
  END IF;
  IF NOT public.check_rate_limit('demo:board', 600, 600) THEN
    RAISE EXCEPTION 'The demo is busy right now. Please try again in a few minutes.';
  END IF;
  UPDATE public.orders
  SET status = p_status::public.order_status,
      completed_at = CASE WHEN p_status = 'completed' THEN now() ELSE completed_at END
  WHERE id = o.id;
END;
$$;
REVOKE ALL ON FUNCTION public.demo_set_order_status(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.demo_set_order_status(UUID, TEXT) TO anon, authenticated;

-- 4. Mark a demo order paid. Same rules as settle_order_payment, fenced to the demo cafe.
CREATE OR REPLACE FUNCTION public.demo_settle_order(p_order_id UUID, p_method TEXT)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_biz UUID := public.demo_business_id();
  o public.orders%ROWTYPE;
BEGIN
  IF p_method IS NULL OR p_method NOT IN ('cash', 'card', 'raast', 'easypaisa', 'jazzcash', 'bank_transfer', 'other') THEN
    RAISE EXCEPTION 'Unsupported payment method';
  END IF;
  SELECT * INTO o FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR v_biz IS NULL OR o.business_id <> v_biz
     OR o.created_at <= now() - interval '3 hours' OR o.status = 'cancelled' THEN
    RAISE EXCEPTION 'Order not found';
  END IF;
  IF NOT public.check_rate_limit('demo:board', 600, 600) THEN
    RAISE EXCEPTION 'The demo is busy right now. Please try again in a few minutes.';
  END IF;
  UPDATE public.orders
  SET payment_status = 'paid',
      payment_method = p_method,
      paid_at = now(),
      status = CASE WHEN status = 'ready' THEN 'completed'::public.order_status ELSE status END,
      completed_at = CASE WHEN status = 'ready' THEN now() ELSE completed_at END
  WHERE id = o.id;
END;
$$;
REVOKE ALL ON FUNCTION public.demo_settle_order(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.demo_settle_order(UUID, TEXT) TO anon, authenticated;
