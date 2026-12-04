-- ============================================================
-- SMART TABLE SECURITY: staff-activated table sessions + 4-digit PIN
--
-- Problem: a table's QR id is permanent. Anyone who photographs it (or
-- saves/forwards the link) can place a "Table 5" order from outside the
-- cafe at any time. Regenerating the QR is the only fix today, and it is
-- reactive.
--
-- Fix (opt-in per business via businesses.table_pin_required):
--   1. Staff "activate" a table from the dashboard when a party sits down.
--      That opens a table_sessions row with a random 4-digit PIN and a
--      random access token. It lasts until staff close it or 4 hours pass.
--   2. The customer enters the PIN once (verify-table-pin edge function ->
--      verify_table_pin). A correct PIN returns the session's access token.
--   3. create_order_with_items / add_order_item require that token for
--      any order tied to a table QR. A QR photo alone (no PIN), or a token
--      from an earlier, now-closed visit, cannot place or add to an order.
--
-- Brute force: 10,000 possible PINs. Each session accepts at most 10 wrong
-- PINs (then it refuses new verifications until staff issue a new PIN),
-- so a guesser has a 0.1% chance per session. The edge function adds a
-- per-IP limit on top. Devices that already verified keep working after a
-- lockout, so a stranger can't kick a seated party off its own table.
--
-- Default OFF: no behavior change for any existing business until the
-- owner turns it on in Dashboard -> Table Security.
-- ============================================================

-- ---------- 1. Business setting ----------
ALTER TABLE public.businesses
  ADD COLUMN IF NOT EXISTS table_pin_required BOOLEAN NOT NULL DEFAULT false;

-- Column-level grants are explicit in this project (see
-- 20260710040000_fix_column_privilege_enforcement.sql). Without these,
-- every businesses query naming (or *-expanding to) this column fails
-- with 42501. Not sensitive: it only says whether the cafe asks for a PIN.
GRANT SELECT (table_pin_required) ON public.businesses TO anon, authenticated;
-- Writable by authenticated, but the existing "Owners can update their
-- business" RLS policy still limits the UPDATE to the business owner.
GRANT UPDATE (table_pin_required) ON public.businesses TO authenticated;

-- ---------- 2. table_sessions ----------
CREATE TABLE IF NOT EXISTS public.table_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  qr_code_id UUID NOT NULL REFERENCES public.qr_codes(id) ON DELETE CASCADE,
  pin TEXT NOT NULL CHECK (pin ~ '^[0-9]{4}$'),
  -- Bearer secret handed to verified devices. Never granted to any client
  -- role (see column grants below) — only SECURITY DEFINER functions read it.
  access_token TEXT NOT NULL CHECK (length(access_token) >= 32),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'closed')),
  failed_attempts INTEGER NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  activated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  activated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  closed_at TIMESTAMPTZ
);

-- At most one open session per table. activate_table_session closes the
-- old one before opening a new one.
CREATE UNIQUE INDEX IF NOT EXISTS idx_table_sessions_one_active
  ON public.table_sessions (qr_code_id) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_table_sessions_business_status
  ON public.table_sessions (business_id, status);

ALTER TABLE public.table_sessions ENABLE ROW LEVEL SECURITY;

-- Every write goes through the SECURITY DEFINER functions below. Clients
-- get read-only access to the non-secret columns, scoped by RLS to their
-- own business. anon gets nothing.
REVOKE ALL ON public.table_sessions FROM PUBLIC, anon, authenticated;
GRANT SELECT (
  id, business_id, qr_code_id, pin, status, failed_attempts,
  activated_at, expires_at, closed_at
) ON public.table_sessions TO authenticated;

DROP POLICY IF EXISTS "Business members view table sessions" ON public.table_sessions;
CREATE POLICY "Business members view table sessions" ON public.table_sessions
  FOR SELECT USING (public.is_business_member(auth.uid(), business_id));

-- ---------- 3. Internal helpers (no client grant) ----------
-- 4 digits from gen_random_uuid(), which draws on pg_strong_random (a
-- CSPRNG) on PG13+; random() is not cryptographically secure. The first 8
-- hex chars of a v4 UUID are fully random; modulo bias is ~2e-6.
CREATE OR REPLACE FUNCTION public.generate_table_pin()
RETURNS TEXT LANGUAGE sql VOLATILE SET search_path = public AS $$
  SELECT lpad(
    ((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))::bit(32)::bigint) % 10000)::text,
    4, '0'
  )
$$;
REVOKE EXECUTE ON FUNCTION public.generate_table_pin() FROM PUBLIC, anon, authenticated;

-- True when p_token is the access token of the table's currently open,
-- unexpired session. Deliberately ignores failed_attempts: a lockout only
-- stops NEW verifications, it never cuts off a party already seated.
CREATE OR REPLACE FUNCTION public.table_session_token_valid(p_qr_code_id UUID, p_token TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p_qr_code_id IS NOT NULL AND p_token IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.table_sessions s
    WHERE s.qr_code_id = p_qr_code_id
      AND s.status = 'active'
      AND s.expires_at > now()
      AND s.access_token = p_token
  )
$$;
REVOKE EXECUTE ON FUNCTION public.table_session_token_valid(UUID, TEXT) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.table_session_open(p_qr_code_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.table_sessions s
    WHERE s.qr_code_id = p_qr_code_id AND s.status = 'active' AND s.expires_at > now()
  )
$$;
REVOKE EXECUTE ON FUNCTION public.table_session_open(UUID) FROM PUBLIC, anon, authenticated;

-- ---------- 4. Staff actions (authenticated, membership-checked) ----------
-- Opens a fresh session for a table (closing any previous one), so it also
-- serves as "New PIN": every device verified under the old PIN loses
-- access immediately.
CREATE OR REPLACE FUNCTION public.activate_table_session(p_qr_code_id UUID)
RETURNS TABLE(session_id UUID, pin TEXT, expires_at TIMESTAMPTZ)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_business_id UUID;
  v_session_id UUID;
  v_pin TEXT;
  v_expires TIMESTAMPTZ;
BEGIN
  -- Row lock on the QR serialises two staff members activating the same
  -- table at once (otherwise the second INSERT would hit the unique index).
  SELECT q.business_id INTO v_business_id
  FROM public.qr_codes q
  WHERE q.id = p_qr_code_id AND q.is_active = true
  FOR UPDATE;
  IF v_business_id IS NULL THEN
    RAISE EXCEPTION 'Table not found';
  END IF;
  IF auth.uid() IS NULL OR NOT public.is_business_member(auth.uid(), v_business_id) THEN
    RAISE EXCEPTION 'Not authorized for this business';
  END IF;
  IF NOT public.check_rate_limit('table_session:activate:' || auth.uid()::text, 120, 300) THEN
    RAISE EXCEPTION 'Too many table activations — please wait a moment and try again.';
  END IF;

  UPDATE public.table_sessions
  SET status = 'closed', closed_at = now()
  WHERE qr_code_id = p_qr_code_id AND status = 'active';

  v_pin := public.generate_table_pin();
  v_expires := now() + interval '4 hours';
  INSERT INTO public.table_sessions (business_id, qr_code_id, pin, access_token, activated_by, expires_at)
  VALUES (
    v_business_id, p_qr_code_id, v_pin,
    replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
    auth.uid(), v_expires
  )
  RETURNING table_sessions.id INTO v_session_id;

  RETURN QUERY SELECT v_session_id, v_pin, v_expires;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.activate_table_session(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.activate_table_session(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.close_table_session(p_qr_code_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_business_id UUID;
BEGIN
  SELECT q.business_id INTO v_business_id FROM public.qr_codes q WHERE q.id = p_qr_code_id;
  IF v_business_id IS NULL THEN
    RAISE EXCEPTION 'Table not found';
  END IF;
  IF auth.uid() IS NULL OR NOT public.is_business_member(auth.uid(), v_business_id) THEN
    RAISE EXCEPTION 'Not authorized for this business';
  END IF;
  UPDATE public.table_sessions
  SET status = 'closed', closed_at = now()
  WHERE qr_code_id = p_qr_code_id AND status = 'active';
END;
$$;
REVOKE EXECUTE ON FUNCTION public.close_table_session(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.close_table_session(UUID) TO authenticated;

-- ---------- 5. Customer: PIN verification (service role only) ----------
-- Returns a result row instead of RAISE-ing on a wrong PIN: an exception
-- would roll back the failed_attempts increment, which is the whole
-- brute-force defense. Called only by the verify-table-pin edge function,
-- which adds the per-IP limit.
CREATE OR REPLACE FUNCTION public.verify_table_pin(p_qr_code_id UUID, p_pin TEXT)
RETURNS TABLE(ok BOOLEAN, access_token TEXT, expires_at TIMESTAMPTZ, error TEXT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_s RECORD;
BEGIN
  SELECT s.id, s.pin, s.access_token, s.expires_at, s.failed_attempts INTO v_s
  FROM public.table_sessions s
  JOIN public.qr_codes q ON q.id = s.qr_code_id AND q.is_active = true
  JOIN public.businesses b ON b.id = s.business_id AND b.is_active = true
  WHERE s.qr_code_id = p_qr_code_id AND s.status = 'active' AND s.expires_at > now()
  FOR UPDATE OF s;

  IF v_s.id IS NULL THEN
    RETURN QUERY SELECT false, NULL::TEXT, NULL::TIMESTAMPTZ,
      'This table isn''t open for ordering yet — please ask staff to activate your table and give you the table PIN.'::TEXT;
    RETURN;
  END IF;

  IF v_s.failed_attempts >= 10 THEN
    RETURN QUERY SELECT false, NULL::TEXT, NULL::TIMESTAMPTZ,
      'Too many wrong PIN attempts for this table — please ask staff for a new table PIN.'::TEXT;
    RETURN;
  END IF;

  IF p_pin IS NULL OR p_pin !~ '^[0-9]{4}$' OR p_pin <> v_s.pin THEN
    UPDATE public.table_sessions SET failed_attempts = failed_attempts + 1 WHERE id = v_s.id;
    RETURN QUERY SELECT false, NULL::TEXT, NULL::TIMESTAMPTZ,
      'Wrong table PIN — please check with staff and try again.'::TEXT;
    RETURN;
  END IF;

  RETURN QUERY SELECT true, v_s.access_token, v_s.expires_at, NULL::TEXT;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.verify_table_pin(UUID, TEXT) FROM PUBLIC, anon, authenticated;

-- ---------- 6. Customer: read-only table status (anon) ----------
-- Point lookup keyed by a QR id the caller already scanned (same model as
-- resolve_qr_code). Tells the menu page whether to ask for a PIN; never
-- returns the PIN or token.
CREATE OR REPLACE FUNCTION public.get_table_access(p_qr_code_id UUID, p_table_session_token TEXT DEFAULT NULL)
RETURNS TABLE(pin_required BOOLEAN, session_active BOOLEAN, token_valid BOOLEAN)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT b.table_pin_required,
         public.table_session_open(q.id),
         public.table_session_token_valid(q.id, p_table_session_token)
  FROM public.qr_codes q
  JOIN public.businesses b ON b.id = q.business_id
  WHERE q.id = p_qr_code_id AND q.is_active = true
$$;
REVOKE EXECUTE ON FUNCTION public.get_table_access(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_table_access(UUID, TEXT) TO anon, authenticated;

-- ---------- 7. get_active_order_for_table: hide the table's order without a valid session ----------
-- Without this, a QR photo still revealed the table's live order id, which
-- is enough to read it through get_order_status. Old 1-arg signature is
-- dropped so PostgREST resolves {p_qr_code_id} calls (from the currently
-- deployed frontend) to this version via the DEFAULT.
DROP FUNCTION IF EXISTS public.get_active_order_for_table(UUID);
CREATE OR REPLACE FUNCTION public.get_active_order_for_table(p_qr_code_id UUID, p_table_session_token TEXT DEFAULT NULL)
RETURNS TABLE(id UUID, token_number INTEGER, status public.order_status, business_id UUID)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT o.id, o.token_number, o.status, o.business_id
  FROM public.orders o
  JOIN public.qr_codes q ON q.business_id = o.business_id AND q.table_number = o.table_number
  JOIN public.businesses b ON b.id = q.business_id
  WHERE q.id = p_qr_code_id AND q.is_active = true
    AND o.status IN ('pending','preparing','ready')
    AND (NOT b.table_pin_required OR public.table_session_token_valid(q.id, p_table_session_token))
  ORDER BY o.created_at DESC LIMIT 1
$$;
REVOKE EXECUTE ON FUNCTION public.get_active_order_for_table(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_active_order_for_table(UUID, TEXT) TO anon, authenticated;

-- ---------- 8. create_order_with_items: require the session token ----------
-- Body carried forward unchanged from 20260727000000_shorten_table_cooldown.sql
-- except the new p_table_session_token parameter and the PIN check. The
-- old 7-arg signature is dropped; the DEFAULT NULL keeps the currently
-- deployed create-order edge function working (named-arg call without the
-- token) for every business that hasn't turned the PIN on.
DROP FUNCTION IF EXISTS public.create_order_with_items(TEXT, TEXT, TEXT, JSONB, UUID, public.order_type, TEXT);
CREATE OR REPLACE FUNCTION public.create_order_with_items(
  p_business_slug TEXT,
  p_customer_name TEXT,
  p_customer_phone TEXT,
  p_items JSONB,
  p_qr_code_id UUID,
  p_order_type public.order_type,
  p_notes TEXT,
  p_table_session_token TEXT DEFAULT NULL
) RETURNS TABLE(id UUID, token_number INTEGER, total_amount NUMERIC)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_business_id UUID;
  v_pin_required BOOLEAN;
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
  SELECT b.id, b.table_pin_required INTO v_business_id, v_pin_required
  FROM public.businesses b WHERE b.slug = p_business_slug AND b.is_active = true;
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

  -- Smart Table Security. Any order tied to a table QR (dine-in, or a
  -- takeaway placed from a table QR) needs the open session's token.
  -- Both messages contain "table PIN": the menu page keys off that phrase
  -- to reopen the PIN prompt.
  IF v_pin_required AND p_qr_code_id IS NOT NULL
     AND NOT public.table_session_token_valid(p_qr_code_id, p_table_session_token) THEN
    IF NOT public.table_session_open(p_qr_code_id) THEN
      RAISE EXCEPTION 'This table isn''t open for ordering yet — please ask staff to activate your table and give you the table PIN.';
    END IF;
    RAISE EXCEPTION 'Please enter the table PIN from staff to place your order.';
  END IF;

  -- Resolved here only for the cooldown check below — the actual
  -- authoritative resolution (and rejection of an invalid/inactive QR)
  -- still happens in trg_resolve_order_table during the INSERT itself.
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
-- Same rule as before: only the create-order edge function (service role)
-- may call this, so its per-IP rate limit can't be bypassed.
REVOKE EXECUTE ON FUNCTION public.create_order_with_items(TEXT, TEXT, TEXT, JSONB, UUID, public.order_type, TEXT, TEXT) FROM PUBLIC, anon, authenticated;

-- ---------- 9. add_order_item: require the session token ----------
-- Body carried forward from 20260713000000_order_items_table.sql plus the
-- PIN check. Without it, anyone holding a table's order id could keep
-- adding items to that table's bill.
DROP FUNCTION IF EXISTS public.add_order_item(UUID, TEXT, UUID, INTEGER, TEXT, TEXT);
CREATE OR REPLACE FUNCTION public.add_order_item(
  p_order_id UUID,
  p_business_slug TEXT,
  p_menu_item_id UUID,
  p_quantity INTEGER,
  p_added_by_name TEXT,
  p_notes TEXT DEFAULT NULL,
  p_table_session_token TEXT DEFAULT NULL
) RETURNS TABLE(item_id UUID, item_name TEXT, item_price NUMERIC, item_quantity INTEGER, order_total NUMERIC)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_order RECORD;
  v_menu_item RECORD;
  v_qty INTEGER;
  v_item_id UUID;
BEGIN
  SELECT o.id, o.status, o.business_id, o.qr_code_id, o.table_number, b.table_pin_required INTO v_order
  FROM public.orders o JOIN public.businesses b ON b.id = o.business_id
  WHERE o.id = p_order_id AND b.slug = p_business_slug;
  IF v_order.id IS NULL THEN
    RAISE EXCEPTION 'Order not found';
  END IF;
  IF v_order.status NOT IN ('pending', 'preparing') THEN
    RAISE EXCEPTION 'This order can no longer accept new items (status: %). Please place a new order once it completes.', v_order.status;
  END IF;

  IF NOT public.check_rate_limit('add_item:order:' || p_order_id::text, 20, 300) THEN
    RAISE EXCEPTION 'Too many items added too quickly — please wait a moment and try again.';
  END IF;

  -- A table order whose QR was since regenerated has qr_code_id NULL but
  -- still a table_number; table_session_token_valid(NULL, ...) is false,
  -- so it is refused too rather than silently skipping the check.
  IF v_order.table_pin_required
     AND (v_order.qr_code_id IS NOT NULL OR v_order.table_number IS NOT NULL)
     AND NOT public.table_session_token_valid(v_order.qr_code_id, p_table_session_token) THEN
    RAISE EXCEPTION 'Please enter the table PIN from staff to add to this order.';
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
REVOKE EXECUTE ON FUNCTION public.add_order_item(UUID, TEXT, UUID, INTEGER, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;

-- ---------- 10. Retention ----------
-- Carried forward from 20260807020000_retention_jobs.sql, plus old table
-- sessions (they hold PINs/tokens that are useless once closed/expired).
CREATE OR REPLACE FUNCTION public.purge_expired_rows()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  DELETE FROM public.rate_limit_hits
  WHERE created_at < now() - interval '1 day';

  DELETE FROM public.notifications
  WHERE created_at < now() - interval '90 days';

  DELETE FROM public.table_sessions
  WHERE (status = 'closed' AND closed_at < now() - interval '7 days')
     OR expires_at < now() - interval '7 days';
END;
$$;
REVOKE EXECUTE ON FUNCTION public.purge_expired_rows() FROM PUBLIC, anon, authenticated;
