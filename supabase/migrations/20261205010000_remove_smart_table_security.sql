-- ============================================================
-- REMOVE SMART TABLE SECURITY (undo of 20261205000000_smart_table_security.sql)
--
-- The staff-activated table PIN needed a staff member in the loop for every
-- table, which defeats self-ordering. It is being replaced by an automatic
-- presence check (GPS) in a later change, so this puts the schema back
-- exactly as it was before 20261205000000:
--   * create_order_with_items / add_order_item / get_active_order_for_table
--     back to their previous signatures and bodies (copied verbatim from
--     20260727000000_shorten_table_cooldown.sql and
--     20260713000000_order_items_table.sql), with the same grants;
--   * purge_expired_rows back to 20260807020000_retention_jobs.sql;
--   * all table-session functions, table_sessions, and
--     businesses.table_pin_required dropped.
--
-- Rollout order that keeps ordering working throughout: frontend revert and
-- old edge functions first (they never send the token, and the 8-arg
-- functions accept that via DEFAULT NULL), then this migration.
-- ============================================================

-- ---------- order functions: previous signatures ----------
DROP FUNCTION IF EXISTS public.create_order_with_items(TEXT, TEXT, TEXT, JSONB, UUID, public.order_type, TEXT, TEXT);
CREATE OR REPLACE FUNCTION public.create_order_with_items(
  p_business_slug TEXT,
  p_customer_name TEXT,
  p_customer_phone TEXT,
  p_items JSONB,
  p_qr_code_id UUID,
  p_order_type public.order_type,
  p_notes TEXT
) RETURNS TABLE(id UUID, token_number INTEGER, total_amount NUMERIC)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_business_id UUID;
  v_table_number TEXT;
  v_order_id UUID;
  v_item JSONB;
  v_menu_item RECORD;
  v_qty INTEGER;
  v_bucket TEXT;
  v_is_locked BOOLEAN;
  v_max_orders_per_day INTEGER;
  v_today_count INTEGER;
BEGIN
  SELECT b.id INTO v_business_id FROM public.businesses b WHERE b.slug = p_business_slug AND b.is_active = true;
  IF v_business_id IS NULL THEN
    RAISE EXCEPTION 'Business not found or inactive';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) != 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Order must include at least one item';
  END IF;

  SELECT is_locked, max_orders_per_day INTO v_is_locked, v_max_orders_per_day
  FROM public.get_plan_limits(v_business_id);

  IF v_is_locked THEN
    RAISE EXCEPTION 'This cafe isn''t accepting online orders right now. Please order at the counter, or check back later.';
  END IF;

  IF v_max_orders_per_day IS NOT NULL THEN
    SELECT COUNT(*) INTO v_today_count FROM public.orders
    WHERE business_id = v_business_id
      AND created_at >= date_trunc('day', now())
      AND status != 'cancelled';
    IF v_today_count >= v_max_orders_per_day THEN
      RAISE EXCEPTION 'Cafe is currently at capacity for today — please try again tomorrow, or ask staff for help.';
    END IF;
  END IF;

  v_bucket := 'create_order:' || COALESCE('qr:' || p_qr_code_id::text, 'biz:' || v_business_id::text || ':takeaway');
  IF NOT public.check_rate_limit(v_bucket, 8, 300) THEN
    RAISE EXCEPTION 'Too many order attempts for this table — please wait a few minutes and try again.';
  END IF;

  -- Resolved here only for the cooldown check below — the actual
  -- authoritative resolution (and rejection of an invalid/inactive QR)
  -- still happens in trg_resolve_order_table during the INSERT itself,
  -- same as before. An invalid QR just means this lookup finds nothing,
  -- the cooldown check is skipped, and the trigger raises its own error.
  IF p_qr_code_id IS NOT NULL THEN
    SELECT q.table_number INTO v_table_number
    FROM public.qr_codes q
    WHERE q.id = p_qr_code_id AND q.business_id = v_business_id AND q.is_active = true;
  END IF;

  IF v_table_number IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.orders
    WHERE business_id = v_business_id AND table_number = v_table_number
      AND status = 'completed' AND completed_at > now() - interval '12 minutes'
  ) THEN
    RAISE EXCEPTION 'This table was served recently — please wait a few minutes before ordering again, or ask staff for help.';
  END IF;

  BEGIN
    INSERT INTO public.orders (business_id, token_number, customer_name, customer_phone, qr_code_id, order_type, notes)
    VALUES (v_business_id, 0, trim(p_customer_name), NULLIF(trim(p_customer_phone), ''), p_qr_code_id, p_order_type, p_notes)
    RETURNING orders.id INTO v_order_id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'This table already has an active order. Add items to the existing order instead of starting a new one.';
  END;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    SELECT mi.id, mi.name, mi.price INTO v_menu_item
    FROM public.menu_items mi
    WHERE mi.id = (v_item->>'menu_item_id')::uuid AND mi.business_id = v_business_id AND mi.is_available = true;
    IF v_menu_item IS NULL THEN
      RAISE EXCEPTION 'Menu item % is unavailable', v_item->>'menu_item_id';
    END IF;
    v_qty := LEAST(GREATEST(COALESCE((v_item->>'quantity')::int, 1), 1), 50);
    INSERT INTO public.order_items (order_id, menu_item_id, name, price, quantity, notes, added_by_name)
    VALUES (v_order_id, v_menu_item.id, v_menu_item.name, v_menu_item.price, v_qty,
            NULLIF(trim(v_item->>'notes'), ''), trim(p_customer_name));
  END LOOP;

  RETURN QUERY SELECT o.id, o.token_number, o.total_amount FROM public.orders o WHERE o.id = v_order_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.create_order_with_items(TEXT, TEXT, TEXT, JSONB, UUID, public.order_type, TEXT) FROM PUBLIC, anon, authenticated;
-- Explicit, not left to default privileges: the create-order edge function
-- (service role) is the only caller.
GRANT EXECUTE ON FUNCTION public.create_order_with_items(TEXT, TEXT, TEXT, JSONB, UUID, public.order_type, TEXT) TO service_role;

DROP FUNCTION IF EXISTS public.add_order_item(UUID, TEXT, UUID, INTEGER, TEXT, TEXT, TEXT);
CREATE OR REPLACE FUNCTION public.add_order_item(
  p_order_id UUID,
  p_business_slug TEXT,
  p_menu_item_id UUID,
  p_quantity INTEGER,
  p_added_by_name TEXT,
  p_notes TEXT DEFAULT NULL
) RETURNS TABLE(item_id UUID, item_name TEXT, item_price NUMERIC, item_quantity INTEGER, order_total NUMERIC)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_order RECORD;
  v_menu_item RECORD;
  v_qty INTEGER;
  v_item_id UUID;
BEGIN
  SELECT o.id, o.status, o.business_id INTO v_order
  FROM public.orders o JOIN public.businesses b ON b.id = o.business_id
  WHERE o.id = p_order_id AND b.slug = p_business_slug;
  IF v_order IS NULL THEN
    RAISE EXCEPTION 'Order not found';
  END IF;
  IF v_order.status NOT IN ('pending', 'preparing') THEN
    RAISE EXCEPTION 'This order can no longer accept new items (status: %). Please place a new order once it completes.', v_order.status;
  END IF;

  IF NOT public.check_rate_limit('add_item:order:' || p_order_id::text, 20, 300) THEN
    RAISE EXCEPTION 'Too many items added too quickly — please wait a moment and try again.';
  END IF;

  SELECT mi.id, mi.name, mi.price INTO v_menu_item
  FROM public.menu_items mi
  WHERE mi.id = p_menu_item_id AND mi.business_id = v_order.business_id AND mi.is_available = true;
  IF v_menu_item IS NULL THEN
    RAISE EXCEPTION 'Menu item is unavailable';
  END IF;

  v_qty := LEAST(GREATEST(COALESCE(p_quantity, 1), 1), 50);
  INSERT INTO public.order_items (order_id, menu_item_id, name, price, quantity, notes, added_by_name)
  VALUES (p_order_id, v_menu_item.id, v_menu_item.name, v_menu_item.price, v_qty,
          NULLIF(trim(p_notes), ''), trim(p_added_by_name))
  RETURNING order_items.id INTO v_item_id;

  RETURN QUERY
  SELECT v_item_id, v_menu_item.name, v_menu_item.price, v_qty, o.total_amount
  FROM public.orders o WHERE o.id = p_order_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.add_order_item(UUID, TEXT, UUID, INTEGER, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.add_order_item(UUID, TEXT, UUID, INTEGER, TEXT, TEXT) TO service_role;

DROP FUNCTION IF EXISTS public.get_active_order_for_table(UUID, TEXT);
CREATE OR REPLACE FUNCTION public.get_active_order_for_table(p_qr_code_id UUID)
RETURNS TABLE(id UUID, token_number INTEGER, status public.order_status, business_id UUID)
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT o.id, o.token_number, o.status, o.business_id
  FROM public.orders o
  JOIN public.qr_codes q ON q.business_id = o.business_id AND q.table_number = o.table_number
  WHERE q.id = p_qr_code_id AND q.is_active = true AND o.status IN ('pending','preparing','ready')
  ORDER BY o.created_at DESC LIMIT 1
$$;
GRANT EXECUTE ON FUNCTION public.get_active_order_for_table(UUID) TO anon, authenticated;

-- ---------- retention job: previous body ----------
CREATE OR REPLACE FUNCTION public.purge_expired_rows()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- The longest window any caller uses is 3600s (create_business:owner),
  -- so a day of slack is far more than enough to never delete a row that
  -- is still counting toward a live limit.
  DELETE FROM public.rate_limit_hits
  WHERE created_at < now() - interval '1 day';

  -- 90 days keeps a useful history for anyone scrolling back, well past
  -- the 50 the bell actually renders.
  DELETE FROM public.notifications
  WHERE created_at < now() - interval '90 days';
END;
$$;
REVOKE EXECUTE ON FUNCTION public.purge_expired_rows() FROM PUBLIC, anon, authenticated;

-- ---------- table-session objects ----------
DROP FUNCTION IF EXISTS public.get_table_access(UUID, TEXT);
DROP FUNCTION IF EXISTS public.verify_table_pin(UUID, TEXT);
DROP FUNCTION IF EXISTS public.activate_table_session(UUID);
DROP FUNCTION IF EXISTS public.close_table_session(UUID);
DROP FUNCTION IF EXISTS public.table_session_open(UUID);
DROP FUNCTION IF EXISTS public.table_session_token_valid(UUID, TEXT);
DROP FUNCTION IF EXISTS public.generate_table_pin();
DROP TABLE IF EXISTS public.table_sessions;
-- Its column-level grants go with it.
ALTER TABLE public.businesses DROP COLUMN IF EXISTS table_pin_required;
