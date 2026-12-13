-- ============================================================
-- PAYMENT PROOFS: "Cash" or "Online + screenshot"
--
-- Before: a customer could tap "I've paid" with nothing behind it. Staff
-- still had to confirm, but a busy cashier could miss it or confirm blind.
--
-- Now the bill offers two choices:
--   * Cash   -> staff are alerted that table X will pay cash; a waiter
--               collects it and staff tap "Cash received". (request_cash_payment)
--   * Online -> the customer pays into the restaurant's own account, then
--               MUST upload a screenshot. Only the upload marks the order
--               "claimed"; staff look at the screenshot, check their own
--               Easypaisa / JazzCash / bank app, then tap Received / Not
--               received. A screenshot never marks an order paid by itself.
--
-- Security model:
--   * Screenshots live in a PRIVATE bucket. There is no INSERT/UPDATE/DELETE
--     policy at all, so only the service role (the submit-payment-proof edge
--     function) can write. Only members of that business can read, and only
--     through short-lived signed URLs.
--   * The guest write path (record_payment_proof) has no anon/authenticated
--     EXECUTE grant - it is reachable only through the edge function, which
--     validates the file (real image bytes, size cap) and rate-limits per IP,
--     the same pattern as create_order_with_items.
--   * The old direct claim_order_payment RPC is dropped, so "I've paid"
--     cannot be sent without a screenshot by calling the API by hand.
--   * The same image (by SHA-256) can be used only once per restaurant,
--     forever (the hash row is kept even after the file is deleted), so an
--     old or borrowed screenshot is refused.
--   * At most 3 screenshots per order.
--   * Retention: files are deleted after 30 days (the edge function sweeps
--     expired files on each upload; SQL can't delete storage objects).
-- ============================================================

-- 1. private bucket (3 MB cap; the app re-encodes photos to ~1600px JPEG)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('payment-proofs', 'payment-proofs', false, 3145728, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO NOTHING;

-- Read-only for the restaurant's own members. Path is <business_id>/<order_id>/<file>.
CREATE POLICY "Business members view their payment proofs"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'payment-proofs'
  AND public.is_business_member(auth.uid(), ((storage.foldername(name))[1])::uuid)
);

-- 2. one row per uploaded screenshot
CREATE TABLE public.payment_proofs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  -- SET NULL, not CASCADE: if an owner deletes an order, the row (and its
  -- file path) must survive so the 30-day sweep can still remove the file.
  order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL,
  storage_path TEXT NOT NULL UNIQUE CHECK (length(storage_path) <= 200),
  sha256 TEXT NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  method TEXT NOT NULL CHECK (method IN ('raast', 'easypaisa', 'jazzcash', 'bank_transfer', 'other')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  file_deleted_at TIMESTAMPTZ,
  UNIQUE (business_id, sha256)
);
CREATE INDEX idx_payment_proofs_order ON public.payment_proofs (order_id);
CREATE INDEX idx_payment_proofs_expiring ON public.payment_proofs (created_at) WHERE file_deleted_at IS NULL;

ALTER TABLE public.payment_proofs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Business members view payment proofs" ON public.payment_proofs
  FOR SELECT USING (public.is_business_member(auth.uid(), business_id));
REVOKE ALL ON public.payment_proofs FROM anon, authenticated;
GRANT SELECT ON public.payment_proofs TO authenticated;

-- 3. the screenshot behind the current claim (authenticated already has
-- table-level SELECT on orders; anon's column-level SELECT does not include it)
ALTER TABLE public.orders
  ADD COLUMN payment_proof_id UUID REFERENCES public.payment_proofs(id) ON DELETE SET NULL;

-- 4. no more screenshot-less "I've paid"
DROP FUNCTION IF EXISTS public.claim_order_payment(TEXT, UUID, TEXT);

-- 5. shared checks for an online claim (used before and after the upload)
CREATE FUNCTION public.payment_proof_check(p_business_slug TEXT, p_order_id UUID, p_method TEXT)
RETURNS UUID -- the order's business_id
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o public.orders%ROWTYPE;
  s public.business_payment_settings%ROWTYPE;
BEGIN
  IF p_method IS NULL OR p_method NOT IN ('raast', 'easypaisa', 'jazzcash', 'bank_transfer', 'other') THEN
    RAISE EXCEPTION 'Unsupported payment method';
  END IF;
  SELECT o2.* INTO o
  FROM public.orders o2 JOIN public.businesses b ON b.id = o2.business_id
  WHERE b.slug = p_business_slug AND o2.id = p_order_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found'; END IF;
  IF o.status = 'cancelled' THEN RAISE EXCEPTION 'This order was cancelled'; END IF;
  IF o.payment_status = 'paid' THEN RAISE EXCEPTION 'This order is already paid'; END IF;
  IF o.payment_status = 'claimed' THEN
    RAISE EXCEPTION 'Your screenshot was already sent. Staff will confirm it shortly.';
  END IF;

  SELECT * INTO s FROM public.business_payment_settings WHERE business_id = o.business_id;
  IF s.business_id IS NULL OR NOT s.online_payments_enabled THEN
    RAISE EXCEPTION 'This restaurant is not taking online payments';
  END IF;
  -- The method must be one of the accounts the restaurant actually listed.
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(s.accounts) a WHERE a->>'type' = p_method) THEN
    RAISE EXCEPTION 'Unsupported payment method';
  END IF;
  IF (SELECT count(*) FROM public.payment_proofs WHERE order_id = o.id) >= 3 THEN
    RAISE EXCEPTION 'Too many screenshots for this order. Please pay at the counter.';
  END IF;
  RETURN o.business_id;
END;
$$;
REVOKE ALL ON FUNCTION public.payment_proof_check(TEXT, UUID, TEXT) FROM PUBLIC, anon, authenticated;

-- 6. record an uploaded screenshot and mark the order "claimed" (service role only)
CREATE FUNCTION public.record_payment_proof(
  p_business_slug TEXT, p_order_id UUID, p_method TEXT, p_storage_path TEXT, p_sha256 TEXT
)
RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_business UUID;
  v_proof UUID;
  o public.orders%ROWTYPE;
BEGIN
  -- Lock the order first so two uploads can't both pass the checks.
  PERFORM 1 FROM public.orders o2 JOIN public.businesses b ON b.id = o2.business_id
  WHERE b.slug = p_business_slug AND o2.id = p_order_id
  FOR UPDATE OF o2;

  v_business := public.payment_proof_check(p_business_slug, p_order_id, p_method);
  IF p_storage_path IS NULL OR p_storage_path NOT LIKE v_business::text || '/' || p_order_id::text || '/%' THEN
    RAISE EXCEPTION 'Invalid file path';
  END IF;
  IF NOT public.check_rate_limit('payment_proof:order:' || p_order_id::text, 5, 3600) THEN
    RAISE EXCEPTION 'Too many attempts. Please ask the staff for help.';
  END IF;

  BEGIN
    INSERT INTO public.payment_proofs (business_id, order_id, storage_path, sha256, method)
    VALUES (v_business, p_order_id, p_storage_path, p_sha256, p_method)
    RETURNING id INTO v_proof;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'This screenshot was already used for another payment. Please upload the screenshot of this payment.';
  END;

  UPDATE public.orders
  SET payment_status = 'claimed', payment_method = p_method,
      payment_claimed_at = now(), payment_proof_id = v_proof
  WHERE id = p_order_id
  RETURNING * INTO o;

  INSERT INTO public.notifications (business_id, order_id, type, title, message, data)
  VALUES (o.business_id, o.id, 'payment_claimed',
    'Payment to confirm · #' || o.token_number,
    CASE WHEN o.table_number IS NOT NULL THEN 'Table ' || o.table_number ELSE 'Takeaway' END
      || ' sent a ' || replace(p_method, '_', ' ') || ' screenshot. Check your account, then confirm.',
    jsonb_build_object('token_number', o.token_number, 'method', p_method));
  RETURN v_proof;
END;
$$;
REVOKE ALL ON FUNCTION public.record_payment_proof(TEXT, UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;

-- 7. guest: "I'll pay cash" (alerts staff; a waiter collects)
CREATE FUNCTION public.request_cash_payment(p_business_slug TEXT, p_order_id UUID)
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
  IF o.payment_status = 'claimed' THEN
    RAISE EXCEPTION 'Your screenshot was already sent. Staff will confirm it shortly.';
  END IF;
  -- Asking again within two minutes is a no-op (no duplicate staff alert).
  IF o.payment_method = 'cash' AND o.bill_requested_at > now() - interval '2 minutes' THEN
    RETURN o.bill_requested_at;
  END IF;
  IF NOT public.check_rate_limit('cash_request:order:' || o.id::text, 5, 3600) THEN
    RAISE EXCEPTION 'Staff already know you are paying cash. They will be with you shortly.';
  END IF;

  UPDATE public.orders SET payment_method = 'cash', bill_requested_at = now() WHERE id = o.id;
  INSERT INTO public.notifications (business_id, order_id, type, title, message, data)
  VALUES (o.business_id, o.id, 'bill_requested',
    'Collect cash · #' || o.token_number,
    CASE WHEN o.table_number IS NOT NULL THEN 'Table ' || o.table_number ELSE 'Takeaway' END || ' will pay in cash',
    jsonb_build_object('token_number', o.token_number, 'method', 'cash'));
  RETURN now();
END;
$$;
REVOKE ALL ON FUNCTION public.request_cash_payment(TEXT, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.request_cash_payment(TEXT, UUID) TO anon, authenticated;

-- 8. "Not received" / undo also detaches the screenshot, so the customer can send a new one
CREATE OR REPLACE FUNCTION public.reset_order_payment(p_order_id UUID)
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
  SET payment_status = 'unpaid', payment_method = NULL, paid_at = NULL,
      payment_claimed_at = NULL, payment_proof_id = NULL
  WHERE id = o.id;
END;
$$;
REVOKE ALL ON FUNCTION public.reset_order_payment(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reset_order_payment(UUID) TO authenticated;

-- 9. the guest bill now also says whether a screenshot is pending / cash was chosen
CREATE OR REPLACE FUNCTION public.get_order_bill(p_business_slug TEXT, p_order_id UUID)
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
  v_proofs INTEGER := 0;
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
  SELECT count(*) INTO v_proofs FROM public.payment_proofs WHERE order_id = o.id;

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
    'cash_requested', (o.payment_status = 'unpaid' AND o.payment_method = 'cash'),
    'proofs_left', GREATEST(3 - v_proofs, 0),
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

-- 10. retention sweep helpers for the edge function (service role only)
CREATE FUNCTION public.expired_payment_proofs(p_limit INTEGER)
RETURNS TABLE(id UUID, storage_path TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p.id, p.storage_path FROM public.payment_proofs p
  WHERE p.file_deleted_at IS NULL AND p.created_at < now() - interval '30 days'
  ORDER BY p.created_at
  LIMIT LEAST(GREATEST(p_limit, 1), 100);
$$;
REVOKE ALL ON FUNCTION public.expired_payment_proofs(INTEGER) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.mark_payment_proofs_deleted(p_ids UUID[])
RETURNS VOID
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.payment_proofs SET file_deleted_at = now()
  WHERE id = ANY(p_ids) AND file_deleted_at IS NULL;
$$;
REVOKE ALL ON FUNCTION public.mark_payment_proofs_deleted(UUID[]) FROM PUBLIC, anon, authenticated;

-- 11. the edge function runs as service_role
GRANT EXECUTE ON FUNCTION public.payment_proof_check(TEXT, UUID, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_payment_proof(TEXT, UUID, TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.expired_payment_proofs(INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.mark_payment_proofs_deleted(UUID[]) TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.payment_proofs TO service_role;
