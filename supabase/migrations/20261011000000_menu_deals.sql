-- Deals remain menu items so they use the existing cart, order validation,
-- and kitchen workflow. original_price is display-only; price remains the
-- amount used by the server when an order is created.
ALTER TABLE public.menu_items
  ADD COLUMN IF NOT EXISTS is_deal BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS original_price NUMERIC(10,2);

ALTER TABLE public.menu_items
  ADD CONSTRAINT menu_items_deal_original_price_check
  CHECK (original_price IS NULL OR (original_price > price AND original_price > 0));
