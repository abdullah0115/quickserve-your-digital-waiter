-- ============================================================
-- BILL & PAYMENTS (no hardware, no payment gateway)
--
-- Every order already has a bill. This adds the missing half: getting paid.
--
--   * Customers see a live bill on their order page, can ask for the bill,
--     and can pay straight into the RESTAURANT's own Raast / Easypaisa /
--     JazzCash / bank account (shown on the bill), then tap "I've paid".
--   * Staff confirm that claim, or settle cash/card, with one tap.
--
-- Money never passes through QuickWaiterz: we only display the restaurant's
-- own account details and record what staff confirm.
--
-- Security model (same as the rest of the app):
--   * New orders columns get NO client UPDATE grant. Payment state changes
--     only through the SECURITY DEFINER functions below, which validate the
--     transition. anon's column-level SELECT on orders is untouched, so the
--     new columns are not publicly listable.
--   * Payment accounts live in their own table: any business member can read
--     them, but only the OWNER can change them (a staff member must not be
--     able to swap in their own account number).
--   * Guests reach a bill only through point-lookup functions keyed by the
--     order's unguessable id (same capability get_order_status uses).
--   * request_order_bill / claim_order_payment are guest writes callable
--     directly (not via an edge function). They are idempotent, touch only
--     that one order's flags, never money/items, and are rate-limited per
--     order — a forged "I've paid" only puts the order in front of staff,
--     who must check their own account before confirming.
-- ============================================================

-- 1. staff alert types (used by the guest functions below)
ALTER TYPE public.notification_type ADD VALUE IF NOT EXISTS 'bill_requested';
ALTER TYPE public.notification_type ADD VALUE IF NOT EXISTS 'payment_claimed';

-- 2. payment state on orders
ALTER TABLE public.orders
  ADD COLUMN payment_status TEXT NOT NULL DEFAULT 'unpaid'
    CHECK (payment_status IN ('unpaid', 'claimed', 'paid')),
  ADD COLUMN payment_method TEXT
    CHECK (payment_method IN ('cash', 'card', 'raast', 'easypaisa', 'jazzcash', 'bank_transfer', 'other')),
  ADD COLUMN paid_at TIMESTAMPTZ,
  ADD COLUMN bill_requested_at TIMESTAMPTZ,
  ADD COLUMN payment_claimed_at TIMESTAMPTZ;

CREATE INDEX idx_orders_unpaid ON public.orders (business_id, created_at)
  WHERE payment_status <> 'paid';

-- 3. the restaurant's own payment accounts
CREATE FUNCTION public.valid_payment_accounts(p_accounts JSONB)
RETURNS BOOLEAN LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE
  a JSONB;
BEGIN
  IF jsonb_typeof(p_accounts) IS DISTINCT FROM 'array' OR jsonb_array_length(p_accounts) > 6 THEN
    RETURN false;
  END IF;
  FOR a IN SELECT value FROM jsonb_array_elements(p_accounts) LOOP
    IF jsonb_typeof(a) IS DISTINCT FROM 'object'
      OR (a->>'type') IS NULL
      OR (a->>'type') NOT IN ('raast', 'easypaisa', 'jazzcash', 'bank_transfer', 'other')
      OR length(trim(coalesce(a->>'account_title', ''))) NOT BETWEEN 1 AND 60
      OR length(trim(coalesce(a->>'account_number', ''))) NOT BETWEEN 3 AND 40
      OR (a->>'account_number') !~ '^[A-Za-z0-9 +@._-]+$'
      OR length(coalesce(a->>'bank_name', '')) > 60 THEN
      RETURN false;
    END IF;
  END LOOP;
  RETURN true;
END;
$$;

CREATE TABLE public.business_payment_settings (
  business_id UUID PRIMARY KEY REFERENCES public.businesses(id) ON DELETE CASCADE,
  accounts JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (public.valid_payment_accounts(accounts)),
  qr_image_url TEXT CHECK (qr_image_url IS NULL OR (qr_image_url ~ '^https://' AND length(qr_image_url) <= 500)),
  instructions TEXT CHECK (instructions IS NULL OR length(instructions) <= 300),
  online_payments_enabled BOOLEAN NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.business_payment_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Business members view payment settings" ON public.business_payment_settings
  FOR SELECT USING (public.is_business_member(auth.uid(), business_id));
CREATE POLICY "Owners insert payment settings" ON public.business_payment_settings
  FOR INSERT WITH CHECK (EXISTS (SELECT 1 FROM public.businesses b WHERE b.id = business_id AND b.owner_id = auth.uid()));
CREATE POLICY "Owners update payment settings" ON public.business_payment_settings
  FOR UPDATE USING (EXISTS (SELECT 1 FROM public.businesses b WHERE b.id = business_id AND b.owner_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.businesses b WHERE b.id = business_id AND b.owner_id = auth.uid()));
CREATE POLICY "Owners delete payment settings" ON public.business_payment_settings
  FOR DELETE USING (EXISTS (SELECT 1 FROM public.businesses b WHERE b.id = business_id AND b.owner_id = auth.uid()));

CREATE TRIGGER trg_business_payment_settings_updated
  BEFORE UPDATE ON public.business_payment_settings
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

REVOKE ALL ON public.business_payment_settings FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.business_payment_settings TO authenticated;

-- 4. guest: read the live bill for one order
CREATE FUNCTION public.get_order_bill(p_business_slug TEXT, p_order_id UUID)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o public.orders%ROWTYPE;
  e public.order_bill_edits%ROWTYPE;
  s public.business_payment_settings%ROWTYPE;
  v_lines JSONB;
  v_subtotal NUMERIC := 0;
  v_discount NUMERIC := 0;
  v_service NUMERIC := 0;
BEGIN
  SELECT o2.* INTO o
  FROM public.orders o2 JOIN public.businesses b ON b.id = o2.business_id
  WHERE b.slug = p_business_slug AND o2.id = p_order_id;
  IF NOT FOUND THEN RETURN NULL; END IF;

  -- Same rule as the staff bill dialog: a saved bill edit wins, otherwise
  -- the bill is the order's own lines.
  SELECT * INTO e FROM public.order_bill_edits WHERE order_id = o.id;
  IF e.order_id IS NOT NULL THEN
    v_discount := e.discount_amount;
    v_service := e.service_charge;
  END IF;
  IF e.order_id IS NOT NULL AND jsonb_typeof(e.items) = 'array' AND jsonb_array_length(e.items) > 0 THEN
    v_lines := e.items;
  ELSE
    SELECT COALESCE(jsonb_agg(jsonb_build_object('name', oi.name, 'price', oi.price, 'quantity', oi.quantity)
                              ORDER BY oi.created_at), '[]'::jsonb)
    INTO v_lines FROM public.order_items oi WHERE oi.order_id = o.id;
  END IF;

  SELECT COALESCE(SUM((l->>'price')::numeric * (l->>'quantity')::numeric), 0)
  INTO v_subtotal FROM jsonb_array_elements(v_lines) l;

  SELECT * INTO s FROM public.business_payment_settings WHERE business_id = o.business_id;

  RETURN jsonb_build_object(
    'order_id', o.id,
    'token_number', o.token_number,
    'order_status', o.status,
    'lines', v_lines,
    'subtotal', v_subtotal,
    'discount', v_discount,
    'service_charge', v_service,
    'total', GREATEST(v_subtotal - v_discount + v_service, 0),
    'payment_status', o.payment_status,
    'payment_method', o.payment_method,
    'paid_at', o.paid_at,
    'bill_requested_at', o.bill_requested_at,
    'payment_claimed_at', o.payment_claimed_at,
    -- Account details only while there is something left to pay.
    'payment_options', CASE
      WHEN o.status = 'cancelled' OR o.payment_status = 'paid'
        OR s.business_id IS NULL OR NOT s.online_payments_enabled THEN NULL
      ELSE jsonb_build_object('accounts', s.accounts, 'qr_image_url', s.qr_image_url, 'instructions', s.instructions)
    END
  );
END;
$$;
REVOKE ALL ON FUNCTION public.get_order_bill(TEXT, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_order_bill(TEXT, UUID) TO anon, authenticated;

-- 5. guest: ask staff for the bill
CREATE FUNCTION public.request_order_bill(p_business_slug TEXT, p_order_id UUID)
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o public.orders%ROWTYPE;
BEGIN
  SELECT o2.* INTO o
  FROM public.orders o2 JOIN public.businesses b ON b.id = o2.business_id
  WHERE b.slug = p_business_slug AND o2.id = p_order_id
  FOR UPDATE OF o2;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found'; END IF;
  IF o.status = 'cancelled' OR o.payment_status = 'paid' THEN
    RAISE EXCEPTION 'This order has nothing left to pay';
  END IF;
  -- Re-asking within two minutes is a no-op (no duplicate staff alert).
  IF o.bill_requested_at IS NOT NULL AND o.bill_requested_at > now() - interval '2 minutes' THEN
    RETURN o.bill_requested_at;
  END IF;
  IF NOT public.check_rate_limit('bill_request:order:' || o.id::text, 5, 3600) THEN
    RAISE EXCEPTION 'Bill already requested. Staff will be with you shortly.';
  END IF;

  UPDATE public.orders SET bill_requested_at = now() WHERE id = o.id;
  INSERT INTO public.notifications (business_id, order_id, type, title, message, data)
  VALUES (o.business_id, o.id, 'bill_requested',
    'Bill requested · #' || o.token_number,
    CASE WHEN o.table_number IS NOT NULL THEN 'Table ' || o.table_number ELSE 'Takeaway' END || ' is asking for the bill',
    jsonb_build_object('token_number', o.token_number));
  RETURN now();
END;
$$;
REVOKE ALL ON FUNCTION public.request_order_bill(TEXT, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.request_order_bill(TEXT, UUID) TO anon, authenticated;

-- 6. guest: "I've paid online" (staff still have to confirm)
CREATE FUNCTION public.claim_order_payment(p_business_slug TEXT, p_order_id UUID, p_method TEXT)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o public.orders%ROWTYPE;
BEGIN
  IF p_method IS NULL OR p_method NOT IN ('raast', 'easypaisa', 'jazzcash', 'bank_transfer', 'other') THEN
    RAISE EXCEPTION 'Unsupported payment method';
  END IF;
  SELECT o2.* INTO o
  FROM public.orders o2 JOIN public.businesses b ON b.id = o2.business_id
  WHERE b.slug = p_business_slug AND o2.id = p_order_id
  FOR UPDATE OF o2;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found'; END IF;
  IF o.status = 'cancelled' THEN RAISE EXCEPTION 'This order was cancelled'; END IF;
  IF o.payment_status = 'paid' THEN RETURN; END IF;
  IF NOT public.check_rate_limit('payment_claim:order:' || o.id::text, 5, 3600) THEN
    RAISE EXCEPTION 'Payment already reported. Staff will confirm it shortly.';
  END IF;

  UPDATE public.orders
  SET payment_status = 'claimed', payment_method = p_method, payment_claimed_at = now()
  WHERE id = o.id;
  INSERT INTO public.notifications (business_id, order_id, type, title, message, data)
  VALUES (o.business_id, o.id, 'payment_claimed',
    'Payment to confirm · #' || o.token_number,
    'Customer says they paid by ' || replace(p_method, '_', ' ') || '. Check your account, then confirm.',
    jsonb_build_object('token_number', o.token_number, 'method', p_method));
END;
$$;
REVOKE ALL ON FUNCTION public.claim_order_payment(TEXT, UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.claim_order_payment(TEXT, UUID, TEXT) TO anon, authenticated;

-- 7. staff: settle (cash/card/confirm online). A ready order is also closed.
CREATE FUNCTION public.settle_order_payment(p_order_id UUID, p_method TEXT)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o public.orders%ROWTYPE;
BEGIN
  IF p_method IS NULL OR p_method NOT IN ('cash', 'card', 'raast', 'easypaisa', 'jazzcash', 'bank_transfer', 'other') THEN
    RAISE EXCEPTION 'Unsupported payment method';
  END IF;
  SELECT * INTO o FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR auth.uid() IS NULL OR NOT public.is_business_member(auth.uid(), o.business_id) THEN
    RAISE EXCEPTION 'Order not found';
  END IF;
  IF o.status = 'cancelled' THEN RAISE EXCEPTION 'A cancelled order cannot be paid'; END IF;

  UPDATE public.orders
  SET payment_status = 'paid',
      payment_method = p_method,
      paid_at = now(),
      status = CASE WHEN status = 'ready' THEN 'completed'::public.order_status ELSE status END,
      completed_at = CASE WHEN status = 'ready' THEN now() ELSE completed_at END
  WHERE id = o.id;
END;
$$;
REVOKE ALL ON FUNCTION public.settle_order_payment(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.settle_order_payment(UUID, TEXT) TO authenticated;

-- 8. staff: undo a mistaken "paid", or reject a claim that never arrived
CREATE FUNCTION public.reset_order_payment(p_order_id UUID)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o public.orders%ROWTYPE;
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR auth.uid() IS NULL OR NOT public.is_business_member(auth.uid(), o.business_id) THEN
    RAISE EXCEPTION 'Order not found';
  END IF;
  UPDATE public.orders
  SET payment_status = 'unpaid', payment_method = NULL, paid_at = NULL, payment_claimed_at = NULL
  WHERE id = o.id;
END;
$$;
REVOKE ALL ON FUNCTION public.reset_order_payment(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reset_order_payment(UUID) TO authenticated;
