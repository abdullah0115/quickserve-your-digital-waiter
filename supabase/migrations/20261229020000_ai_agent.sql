-- The AI agent's calculations. Gemini never calculates: it only asks for these
-- results and writes the words.
-- Security: only the ai-agent edge function (service role) may call them.

-- Today's date in Pakistan (the server clock is UTC).
CREATE FUNCTION public.pakistan_today() RETURNS DATE
LANGUAGE sql STABLE SET search_path = public AS $$ SELECT (now() AT TIME ZONE 'Asia/Karachi')::date $$;

-- 1. Forecast: average of the same weekday in the last 8 weeks, + 10%, rounded up.
CREATE FUNCTION public.agent_forecast(p_business_id UUID, p_date DATE)
RETURNS TABLE(dish TEXT, total_sold BIGINT, average NUMERIC, prepare INT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT oi.name, SUM(oi.quantity), ROUND(SUM(oi.quantity) / 8.0, 1), CEIL(SUM(oi.quantity) / 8.0 * 1.1)::int
  FROM orders o JOIN order_items oi ON oi.order_id = o.id
  WHERE o.business_id = p_business_id AND o.status <> 'cancelled'
    AND (o.created_at AT TIME ZONE 'Asia/Karachi')::date BETWEEN pakistan_today() - 56 AND pakistan_today() - 1
    AND EXTRACT(dow FROM o.created_at AT TIME ZONE 'Asia/Karachi') = EXTRACT(dow FROM p_date)
  GROUP BY oi.name ORDER BY 4 DESC, 1;
$$;

-- 2. Every menu dish: sold in the last 7 days and in the 7 days before that.
CREATE FUNCTION public.agent_weekly_sales(p_business_id UUID)
RETURNS TABLE(dish TEXT, this_week BIGINT, last_week BIGINT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT m.name,
         COALESCE(SUM(s.quantity) FILTER (WHERE s.day >= pakistan_today() - 7), 0),
         COALESCE(SUM(s.quantity) FILTER (WHERE s.day <  pakistan_today() - 7), 0)
  FROM menu_items m
  LEFT JOIN (
    SELECT oi.menu_item_id, oi.quantity, (o.created_at AT TIME ZONE 'Asia/Karachi')::date AS day
    FROM orders o JOIN order_items oi ON oi.order_id = o.id
    WHERE o.business_id = p_business_id AND o.status <> 'cancelled'
      AND (o.created_at AT TIME ZONE 'Asia/Karachi')::date BETWEEN pakistan_today() - 14 AND pakistan_today() - 1
  ) s ON s.menu_item_id = m.id
  WHERE m.business_id = p_business_id
  GROUP BY m.id, m.name ORDER BY 2, 1;
$$;

-- 3. Regular customers (3+ visits) who have not come for more than 14 days.
CREATE FUNCTION public.agent_missing_customers(p_business_id UUID)
RETURNS TABLE(name TEXT, visits BIGINT, days_away INT, favourite_dish TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT o.customer_name, COUNT(DISTINCT o.id),
         pakistan_today() - MAX((o.created_at AT TIME ZONE 'Asia/Karachi')::date),
         mode() WITHIN GROUP (ORDER BY oi.name)   -- the dish ordered most often
  FROM orders o JOIN order_items oi ON oi.order_id = o.id
  WHERE o.business_id = p_business_id AND o.status <> 'cancelled'
  GROUP BY o.customer_name, o.customer_phone
  HAVING COUNT(DISTINCT o.id) >= 3
     AND pakistan_today() - MAX((o.created_at AT TIME ZONE 'Asia/Karachi')::date) > 14
  ORDER BY 2 DESC LIMIT 5;
$$;

REVOKE EXECUTE ON FUNCTION public.agent_forecast, public.agent_weekly_sales, public.agent_missing_customers FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agent_forecast, public.agent_weekly_sales, public.agent_missing_customers TO service_role;
