-- A fixed combo is an orderable menu item: existing edge endpoints, rate
-- limits, server price lookup, offline queue and analytics continue to apply.
ALTER TABLE public.menu_items
  ADD COLUMN is_deal boolean NOT NULL DEFAULT false,
  ADD COLUMN deal_items jsonb NOT NULL DEFAULT '[]'::jsonb;

GRANT SELECT (is_deal, deal_items) ON public.menu_items TO anon, authenticated;
GRANT INSERT (is_deal, deal_items), UPDATE (is_deal, deal_items)
  ON public.menu_items TO authenticated;

CREATE FUNCTION public.validate_menu_deal()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  part jsonb;
  component public.menu_items%ROWTYPE;
  seen uuid[] := '{}';
  component_id uuid;
BEGIN
  IF jsonb_typeof(NEW.deal_items) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Deal contents must be an array';
  END IF;
  IF NOT NEW.is_deal THEN
    IF jsonb_array_length(NEW.deal_items) <> 0 THEN
      RAISE EXCEPTION 'Only deals can include combo items';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.price <= 0 OR NEW.price > 1000000 THEN
    RAISE EXCEPTION 'Deal price must be between 0 and 1000000';
  END IF;
  -- A deleted component must not prevent staff from hiding or renaming an
  -- existing deal. Validate references when the composition/business changes;
  -- checkout still revalidates every component on every purchase.
  IF TG_OP = 'UPDATE' AND NEW.deal_items IS NOT DISTINCT FROM OLD.deal_items
    AND NEW.business_id = OLD.business_id AND OLD.is_deal THEN
    RETURN NEW;
  END IF;
  IF jsonb_array_length(NEW.deal_items) NOT BETWEEN 1 AND 20 THEN
    RAISE EXCEPTION 'A deal must include between 1 and 20 different items';
  END IF;
  FOR part IN SELECT value FROM jsonb_array_elements(NEW.deal_items) LOOP
    IF jsonb_typeof(part) IS DISTINCT FROM 'object'
      OR jsonb_typeof(part->'quantity') IS DISTINCT FROM 'number'
      OR (part->>'quantity') !~ '^[0-9]+$'
      OR (part->>'quantity')::numeric NOT BETWEEN 1 AND 20 THEN
      RAISE EXCEPTION 'Each deal item needs a quantity between 1 and 20';
    END IF;
    component_id := (part->>'menu_item_id')::uuid;
    IF component_id = NEW.id OR component_id = ANY(seen) THEN
      RAISE EXCEPTION 'Deal items must be unique and cannot include the deal itself';
    END IF;
    SELECT * INTO component FROM public.menu_items
      WHERE id = component_id AND business_id = NEW.business_id FOR SHARE;
    IF NOT FOUND OR component.is_deal THEN
      RAISE EXCEPTION 'Deal contents must be regular items from this business';
    END IF;
    seen := array_append(seen, component_id);
  END LOOP;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.validate_menu_deal() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER trg_validate_menu_deal
  BEFORE INSERT OR UPDATE ON public.menu_items
  FOR EACH ROW EXECUTE FUNCTION public.validate_menu_deal();

-- Validate contents again at checkout and snapshot their server-owned names
-- into the order line. Kitchen, bills and order history already render name;
-- a later menu edit cannot change the contents of a previous order.
CREATE FUNCTION public.snapshot_order_deal()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  deal public.menu_items%ROWTYPE;
  component public.menu_items%ROWTYPE;
  part jsonb;
  contents text[] := '{}';
  order_business uuid;
BEGIN
  SELECT * INTO deal FROM public.menu_items WHERE id = NEW.menu_item_id FOR SHARE;
  IF NOT FOUND OR NOT deal.is_deal THEN RETURN NEW; END IF;
  SELECT business_id INTO order_business FROM public.orders WHERE id = NEW.order_id;
  IF deal.business_id IS DISTINCT FROM order_business OR NOT deal.is_available THEN
    RAISE EXCEPTION 'Deal is unavailable';
  END IF;
  FOR part IN SELECT value FROM jsonb_array_elements(deal.deal_items) LOOP
    SELECT * INTO component FROM public.menu_items
      WHERE id = (part->>'menu_item_id')::uuid
        AND business_id = deal.business_id AND NOT is_deal AND is_available FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'An item in deal "%" is unavailable. Please update your cart.', deal.name;
    END IF;
    contents := array_append(contents, (part->>'quantity') || ' x ' || component.name);
  END LOOP;
  IF cardinality(contents) = 0 THEN RAISE EXCEPTION 'Deal has no items'; END IF;
  NEW.name := deal.name || ' (' || array_to_string(contents, ', ') || ')';
  NEW.price := deal.price;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.snapshot_order_deal() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER trg_snapshot_order_deal BEFORE INSERT ON public.order_items
  FOR EACH ROW EXECUTE FUNCTION public.snapshot_order_deal();
