-- ============================================================
-- Invite-only access: no more automatic 14-day trial.
--
-- Until now every new business got ('trial', 'trialing', now()+14d) from
-- the create_trial_subscription trigger, so anyone who signed up could
-- take live QR orders straight away. Access is now granted by hand from
-- /admin (admin_set_subscription) after talking to the restaurant, so:
--
--   * a new subscription status 'pending' = signed up, not yet activated;
--   * new businesses start as ('trial', 'pending', NULL);
--   * get_plan_limits treats 'pending' as locked, so create_order_with_items
--     refuses customer orders for it (same path as expired/canceled) —
--     enforced server-side, not just hidden in the UI.
--
-- Pending owners can still sign in and set up their menu/tables (the
-- dashboard isn't locked, only customer ordering), which is what makes
-- hand-held onboarding possible before activation.
--
-- Existing rows are NOT touched: businesses already trialing or active
-- keep exactly the access they have today. To activate a business, set
-- its status to 'active' (or 'trialing' with an end date) in /admin.
-- ============================================================

-- 1. allow the new status value
ALTER TABLE public.subscriptions DROP CONSTRAINT IF EXISTS subscriptions_status_check;
ALTER TABLE public.subscriptions
  ADD CONSTRAINT subscriptions_status_check
  CHECK (status IN ('pending', 'trialing', 'active', 'past_due', 'canceled', 'expired'));
ALTER TABLE public.subscriptions ALTER COLUMN status SET DEFAULT 'pending';

-- 2. new businesses start pending (no trial clock)
CREATE OR REPLACE FUNCTION public.create_trial_subscription()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.subscriptions (business_id, plan_type, status, trial_ends_at)
  VALUES (NEW.id, 'trial', 'pending', NULL);
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.create_trial_subscription() FROM PUBLIC, anon, authenticated;

-- 3. 'pending' is locked (same signature as before, so every caller —
-- create_order_with_items, check_table_limit, scan-menu quota — picks it up)
CREATE OR REPLACE FUNCTION public.get_plan_limits(p_business_id UUID)
RETURNS TABLE(
  plan_type TEXT,
  status TEXT,
  is_locked BOOLEAN, -- not yet activated, trial lapsed, or subscription expired/canceled/past_due
  max_tables INTEGER,
  max_orders_per_day INTEGER,
  scan_menu_limit INTEGER,
  analytics_level TEXT
)
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT
    s.plan_type,
    s.status,
    (s.status IN ('pending', 'expired', 'canceled', 'past_due')
      OR (s.plan_type = 'trial' AND s.trial_ends_at IS NOT NULL AND s.trial_ends_at < now())),
    pc.max_tables,
    pc.max_orders_per_day,
    pc.scan_menu_limit,
    pc.analytics_level
  FROM public.subscriptions s
  JOIN public.plan_configs pc ON pc.plan_type = s.plan_type
  WHERE s.business_id = p_business_id;
$$;
REVOKE EXECUTE ON FUNCTION public.get_plan_limits(UUID) FROM PUBLIC, anon, authenticated;

-- 4. the 'trial' plan row stays (limits + FK target for pending/legacy
-- rows) but stops being called a trial anywhere it's displayed
UPDATE public.plan_configs
SET name = 'Starter',
    features = '["Up to 5 tables","25 orders/day","Menu Manager (manual add + 3 AI menu scans)","Kitchen Display Screen","Order tracking","Today''s order count","Email support"]'::jsonb
WHERE plan_type = 'trial';
