-- Managed Setup (Pakistan) is now PKR 10,000/month with no one-time setup fee.
-- The pricing page, home page structured data and the prerendered pages all read
-- these values from plan_configs, and the setup-fee line only renders when
-- setup_fee > 0, so no code change is needed. The International plan is unchanged.
--
-- Note: 20261003000000_managed_plan_pricing.sql (PKR 14,999 + 4,999) was never
-- applied to production. This migration sorts after it, so it wins if that one
-- is ever applied.
UPDATE public.plan_configs
SET monthly_price = 10000,
    setup_fee = 0,
    features = '["Everything in Self-Serve","Priority support","On-site QR print, lamination & table installation","On-site staff training"]'::jsonb
WHERE plan_type = 'managed_pkr';
