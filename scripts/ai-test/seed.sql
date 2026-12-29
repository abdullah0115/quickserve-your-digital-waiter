-- TEST PROJECT ONLY (quickwaiterz-ai-test). Never run this on production.
-- Sample cafe + 8 weeks of made-up orders for the AI agent demo.
-- :OWNER_ID is replaced by scripts/ai-test/seed.mjs.

INSERT INTO public.businesses (id, owner_id, name, slug, tagline, city, country, theme_preset)
VALUES ('a1000000-0000-4000-8000-000000000001', ':OWNER_ID', 'Melbrew (AI demo)', 'melbrew-ai', 'Sample cafe for the AI agent', 'Lahore', 'Pakistan', 'warm_classic')
ON CONFLICT (id) DO NOTHING;

UPDATE public.subscriptions SET plan_type = 'managed_pkr', status = 'active'
WHERE business_id = 'a1000000-0000-4000-8000-000000000001';

INSERT INTO public.qr_codes (business_id, table_number, label)
SELECT 'a1000000-0000-4000-8000-000000000001', n::text, 'Table ' || n FROM generate_series(1, 6) n
WHERE NOT EXISTS (SELECT 1 FROM public.qr_codes WHERE business_id = 'a1000000-0000-4000-8000-000000000001');

DO $$
DECLARE
  biz constant uuid := 'a1000000-0000-4000-8000-000000000001';
  c_hot uuid; c_iced uuid; c_fresh uuid; c_bites uuid; c_sweet uuid;
  i_capp uuid; i_croissant uuid; i_burger uuid; i_fries uuid; i_mint uuid;
  i_iced_spanish uuid; i_brownie uuid;
BEGIN
  IF EXISTS (SELECT 1 FROM menu_items WHERE business_id = biz) THEN RETURN; END IF;

  INSERT INTO menu_categories (business_id, name, display_order) VALUES (biz, 'Hot Coffee', 1) RETURNING id INTO c_hot;
  INSERT INTO menu_categories (business_id, name, display_order) VALUES (biz, 'Iced & Blended', 2) RETURNING id INTO c_iced;
  INSERT INTO menu_categories (business_id, name, display_order) VALUES (biz, 'Refreshers', 3) RETURNING id INTO c_fresh;
  INSERT INTO menu_categories (business_id, name, display_order) VALUES (biz, 'Bites', 4) RETURNING id INTO c_bites;
  INSERT INTO menu_categories (business_id, name, display_order) VALUES (biz, 'Desserts & Bakery', 5) RETURNING id INTO c_sweet;

  -- Hot Coffee
  INSERT INTO menu_items (business_id, category_id, name, description, price, image_url, is_featured, preparation_time, display_order)
  VALUES (biz, c_hot, 'Cappuccino', 'Double-shot espresso with velvety steamed milk and a thick layer of foam.', 650,
    'https://images.unsplash.com/photo-1572442388796-11668a67e53d?w=800&h=600&fit=crop&q=80&auto=format', true, 5, 1)
  RETURNING id INTO i_capp;
  INSERT INTO menu_items (business_id, category_id, name, description, price, image_url, is_featured, preparation_time, display_order) VALUES
  (biz, c_hot, 'Spanish Latte', 'Our signature: espresso, silky milk and a touch of sweetened condensed milk.', 750,
    'https://images.unsplash.com/photo-1541167760496-1628856ab772?w=800&h=600&fit=crop&q=80&auto=format', true, 5, 2),
  (biz, c_hot, 'Caramel Macchiato', 'Vanilla-infused milk marked with espresso and finished with caramel drizzle.', 790,
    'https://images.unsplash.com/photo-1534778101976-62847782c213?w=800&h=600&fit=crop&q=80&auto=format', false, 5, 3),
  (biz, c_hot, 'Americano', 'Two shots of our house-roast espresso topped with hot water. Bold and clean.', 550,
    'https://images.unsplash.com/photo-1514432324607-a09d9b4aefdd?w=800&h=600&fit=crop&q=80&auto=format', false, 4, 4),
  (biz, c_hot, 'Belgian Hot Chocolate', 'Rich Belgian chocolate melted into steamed milk, dusted with cocoa.', 600,
    'https://images.unsplash.com/photo-1542990253-0d0f5be5f0ed?w=800&h=600&fit=crop&q=80&auto=format', false, 5, 5);

  -- Iced & Blended
  INSERT INTO menu_items (business_id, category_id, name, description, price, image_url, is_featured, preparation_time, display_order)
  VALUES (biz, c_iced, 'Iced Spanish Latte', 'Our best-seller over ice: espresso, cold milk and condensed milk.', 790,
    'https://images.unsplash.com/photo-1517701604599-bb29b565090c?w=800&h=600&fit=crop&q=80&auto=format', true, 5, 1)
  RETURNING id INTO i_iced_spanish;
  INSERT INTO menu_items (business_id, category_id, name, description, price, image_url, is_featured, preparation_time, display_order) VALUES
  (biz, c_iced, 'Iced Caramel Latte', 'Chilled espresso and milk swirled with buttery caramel.', 790,
    'https://images.unsplash.com/photo-1461023058943-07fcbe16d735?w=800&h=600&fit=crop&q=80&auto=format', false, 5, 2),
  (biz, c_iced, 'Oreo Mocha Frappe', 'Blended mocha with crushed Oreo, whipped cream and chocolate sauce.', 850,
    'https://images.unsplash.com/photo-1572490122747-3968b75cc699?w=800&h=600&fit=crop&q=80&auto=format', true, 7, 3),
  (biz, c_iced, 'Strawberry Cheesecake Shake', 'Fresh strawberries blended with vanilla ice cream and cheesecake crumble.', 850,
    'https://images.unsplash.com/photo-1579954115545-a95591f28bfc?w=800&h=600&fit=crop&q=80&auto=format', false, 7, 4);

  -- Refreshers
  INSERT INTO menu_items (business_id, category_id, name, description, price, image_url, is_featured, preparation_time, display_order)
  VALUES (biz, c_fresh, 'Mint Margarita', 'Fresh mint and lime blended with ice. A desi summer classic.', 450,
    'https://images.unsplash.com/photo-1551538827-9c037cb4f32a?w=800&h=600&fit=crop&q=80&auto=format', false, 5, 1)
  RETURNING id INTO i_mint;
  INSERT INTO menu_items (business_id, category_id, name, description, price, image_url, is_featured, preparation_time, display_order) VALUES
  (biz, c_fresh, 'Lemon Iced Tea', 'House-brewed black tea, shaken with fresh lemon and served over ice.', 400,
    'https://images.unsplash.com/photo-1556679343-c7306c1976bc?w=800&h=600&fit=crop&q=80&auto=format', false, 4, 2);

  -- Bites
  INSERT INTO menu_items (business_id, category_id, name, description, price, image_url, is_featured, preparation_time, display_order)
  VALUES (biz, c_bites, 'Melbrew Smash Burger', 'Double smashed beef patties, cheddar, pickles and house sauce in a toasted brioche bun.', 1150,
    'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?w=800&h=600&fit=crop&q=80&auto=format', true, 15, 1)
  RETURNING id INTO i_burger;
  INSERT INTO menu_items (business_id, category_id, name, description, price, image_url, is_featured, preparation_time, display_order)
  VALUES (biz, c_bites, 'Parmesan Herb Fries', 'Crispy fries tossed in parmesan, parsley and garlic salt.', 590,
    'https://images.unsplash.com/photo-1573080496219-bb080dd4f877?w=800&h=600&fit=crop&q=80&auto=format', false, 10, 2)
  RETURNING id INTO i_fries;
  INSERT INTO menu_items (business_id, category_id, name, description, price, image_url, is_featured, preparation_time, display_order) VALUES
  (biz, c_bites, 'Hot Honey Wings (6 pcs)', 'Crispy chicken wings glazed in spicy hot honey, served with garlic mayo.', 890,
    'https://images.unsplash.com/photo-1608039755401-742074f0548d?w=800&h=600&fit=crop&q=80&auto=format', false, 15, 3),
  (biz, c_bites, 'BBQ Chicken Pizza', 'Smoky BBQ chicken, mozzarella, red onion and fresh coriander. 10-inch.', 1450,
    'https://images.unsplash.com/photo-1565299624946-b28f40a0ae38?w=800&h=600&fit=crop&q=80&auto=format', false, 20, 4),
  (biz, c_bites, 'Grilled Chicken & Corn Sandwich', 'Pressed sandwich with chicken, sweet corn and melted cheese, with dips.', 790,
    'https://images.unsplash.com/photo-1528735602780-2552fd46c7af?w=800&h=600&fit=crop&q=80&auto=format', false, 12, 5);

  -- Desserts & Bakery
  INSERT INTO menu_items (business_id, category_id, name, description, price, image_url, is_featured, preparation_time, display_order)
  VALUES (biz, c_sweet, 'Fudge Brownie & Ice Cream', 'Warm chocolate fudge brownie with two scoops of vanilla and chocolate sauce.', 750,
    'https://images.unsplash.com/photo-1624353365286-3f8d62daad51?w=800&h=600&fit=crop&q=80&auto=format', true, 8, 1)
  RETURNING id INTO i_brownie;
  INSERT INTO menu_items (business_id, category_id, name, description, price, image_url, is_featured, preparation_time, display_order)
  VALUES (biz, c_sweet, 'Butter Croissant', 'Flaky, golden all-butter croissant, baked fresh every morning.', 450,
    'https://images.unsplash.com/photo-1555507036-ab1f4038808a?w=800&h=600&fit=crop&q=80&auto=format', false, 3, 2)
  RETURNING id INTO i_croissant;
  INSERT INTO menu_items (business_id, category_id, name, description, price, image_url, is_featured, preparation_time, display_order) VALUES
  (biz, c_sweet, 'Blueberry Cheesecake', 'Creamy New York-style cheesecake on a buttery biscuit base, topped with blueberry compote.', 790,
    'https://images.unsplash.com/photo-1533134242443-d4fd215305ad?w=800&h=600&fit=crop&q=80&auto=format', false, 3, 3);

  -- Deals (validated by trg_validate_menu_deal)
  INSERT INTO menu_items (business_id, category_id, name, description, price, image_url, is_deal, deal_items, preparation_time, display_order) VALUES
  (biz, NULL, 'Morning Ritual', 'Cappuccino + Butter Croissant. Save Rs. 110.', 990,
    'https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?w=800&h=600&fit=crop&q=80&auto=format', true,
    jsonb_build_array(jsonb_build_object('menu_item_id', i_capp, 'quantity', 1), jsonb_build_object('menu_item_id', i_croissant, 'quantity', 1)), 5, 1),
  (biz, NULL, 'Smash Burger Combo', 'Smash Burger + Parmesan Fries + Mint Margarita. Save Rs. 300.', 1890,
    'https://images.unsplash.com/photo-1553979459-d2229ba7433b?w=800&h=600&fit=crop&q=80&auto=format', true,
    jsonb_build_array(jsonb_build_object('menu_item_id', i_burger, 'quantity', 1), jsonb_build_object('menu_item_id', i_fries, 'quantity', 1), jsonb_build_object('menu_item_id', i_mint, 'quantity', 1)), 15, 2),
  (biz, NULL, 'Coffee Date for Two', '2 Iced Spanish Lattes + Fudge Brownie & Ice Cream. Save Rs. 340.', 1990,
    'https://images.unsplash.com/photo-1509042239860-f550ce710b93?w=800&h=600&fit=crop&q=80&auto=format', true,
    jsonb_build_array(jsonb_build_object('menu_item_id', i_iced_spanish, 'quantity', 2), jsonb_build_object('menu_item_id', i_brownie, 'quantity', 1)), 8, 3);
END $$;

-- The sample history always ends yesterday, so it is rebuilt every night.
-- Orders placed by hand are kept: only rows marked as sample are replaced.
CREATE SCHEMA IF NOT EXISTS demo;
REVOKE ALL ON SCHEMA demo FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION demo.rebuild_sample_orders() RETURNS void
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE biz constant uuid := 'a1000000-0000-4000-8000-000000000001';
BEGIN
  ALTER TABLE orders DISABLE TRIGGER USER;       -- no 3,000 "new order" alerts
  ALTER TABLE order_items DISABLE TRIGGER USER;
  DELETE FROM orders WHERE business_id = biz AND notes = 'SAMPLE';

  CREATE TEMP TABLE sample_lines ON COMMIT DROP AS
  WITH usual(dish_no, dish, sold) AS (VALUES   -- Sun Mon Tue Wed Thu Fri Sat
    (0, 'Melbrew Smash Burger', ARRAY[40,10,10,12,14,24,30]),
    (1, 'Cappuccino', ARRAY[20,30,26,24,24,20,22]),
    (2, 'Spanish Latte', ARRAY[18,20,18,18,20,20,24]),
    (3, 'Iced Spanish Latte', ARRAY[16,12,12,14,14,20,26]),
    (4, 'Mint Margarita', ARRAY[20,10,10,10,12,20,22]),
    (5, 'Parmesan Herb Fries', ARRAY[28,10,10,12,12,22,26]),
    (6, 'BBQ Chicken Pizza', ARRAY[18,6,6,8,8,40,24]),
    (7, 'Hot Honey Wings (6 pcs)', ARRAY[16,6,6,8,8,20,20]),
    (8, 'Butter Croissant', ARRAY[16,20,18,18,16,12,16]),
    (9, 'Fudge Brownie & Ice Cream', ARRAY[18,8,8,8,10,18,40]),
    (10, 'Blueberry Cheesecake', ARRAY[14,6,6,8,8,14,18]),
    (11, 'Lemon Iced Tea', ARRAY[5,2,2,2,3,4,5]),
    (12, 'Caramel Macchiato', ARRAY[6,4,4,4,4,6,8]),
    (13, 'Americano', ARRAY[4,6,6,6,5,3,4]),
    (14, 'Belgian Hot Chocolate', ARRAY[4,2,3,2,3,4,5]),
    (15, 'Iced Caramel Latte', ARRAY[7,4,4,5,5,7,8]),
    (16, 'Oreo Mocha Frappe', ARRAY[8,3,3,4,4,7,9]),
    (17, 'Strawberry Cheesecake Shake', ARRAY[6,2,2,3,3,5,7]),
    (18, 'Grilled Chicken & Corn Sandwich', ARRAY[7,5,5,4,5,4,6]),
    (19, 'Morning Ritual', ARRAY[3,4,4,3,3,2,3]),
    (20, 'Smash Burger Combo', ARRAY[5,2,2,2,2,4,5]),
    (21, 'Coffee Date for Two', ARRAY[4,1,1,1,2,4,6])
  ), regulars(customer, came, dish, qty) AS (VALUES   -- came = days ago
    ('Ali', ARRAY[2,9,16,23,30,41,54], 'Melbrew Smash Burger', 2),
    ('Ali', ARRAY[2,9,16,23,30,41,54], 'Parmesan Herb Fries', 1),
    ('Sara', ARRAY[1,8,15,29,43], 'Spanish Latte', 1),
    ('Sara', ARRAY[1,8,15,29,43], 'Butter Croissant', 1),
    ('Ahmed', ARRAY[27,34,40,48], 'Iced Spanish Latte', 2),
    ('Hina', ARRAY[19,26,33,47], 'Fudge Brownie & Ice Cream', 2)
  ), days AS (
    SELECT n AS ago, (now() AT TIME ZONE 'Asia/Karachi')::date - n AS day FROM generate_series(1, 56) n
  ), totals AS (   -- some weeks sell a little more, some a little less
    SELECT d.ago, d.day, u.dish,
      ROUND(u.sold[EXTRACT(dow FROM d.day)::int + 1] * (1 + (ARRAY[0.1,-0.1,0.05,-0.05,0.15,-0.15,0.1,-0.1])[((d.ago - 1) / 7 + u.dish_no) % 8 + 1]))::int
      - COALESCE((SELECT SUM(r.qty) FROM regulars r WHERE r.dish = u.dish AND d.ago = ANY(r.came)), 0)::int AS left_over
    FROM days d CROSS JOIN usual u
  ), guest_units AS (
    SELECT t.day, t.dish, (row_number() OVER (PARTITION BY t.day ORDER BY md5(t.dish || t.ago || g)) - 1) / 3 AS order_no
    FROM totals t CROSS JOIN LATERAL generate_series(1, t.left_over) g
  )
  SELECT day, 'Guest' AS customer, order_no::int AS order_no, dish, COUNT(*)::int AS qty FROM guest_units GROUP BY 1, 2, 3, 4
  UNION ALL
  SELECT d.day, r.customer, 1000 + ascii(r.customer) * 200 + ascii(substr(r.customer, 2)), r.dish, r.qty
  FROM regulars r JOIN days d ON d.ago = ANY(r.came);

  INSERT INTO orders (id, business_id, token_number, customer_name, total_amount, status, order_type, notes, created_at, completed_at, payment_status, payment_method, paid_at)
  SELECT md5(l.day || '-' || l.order_no)::uuid, biz, row_number() OVER (PARTITION BY l.day ORDER BY l.order_no), l.customer,
         SUM(l.qty * mi.price), 'completed', 'takeaway', 'SAMPLE', t.at, t.at + interval '25 minutes', 'paid', 'cash', t.at + interval '25 minutes'
  FROM sample_lines l JOIN menu_items mi ON mi.business_id = biz AND mi.name = l.dish
  CROSS JOIN LATERAL (SELECT (l.day + time '11:00' + (l.order_no * 37 % 660) * interval '1 minute') AT TIME ZONE 'Asia/Karachi' AS at) t
  GROUP BY l.day, l.order_no, l.customer, t.at;

  INSERT INTO order_items (order_id, menu_item_id, name, price, quantity, added_by_name, created_at)
  SELECT o.id, mi.id, mi.name, mi.price, l.qty, l.customer, o.created_at
  FROM sample_lines l JOIN menu_items mi ON mi.business_id = biz AND mi.name = l.dish
  JOIN orders o ON o.id = md5(l.day || '-' || l.order_no)::uuid;

  DROP TABLE sample_lines;
  ALTER TABLE orders ENABLE TRIGGER USER;
  ALTER TABLE order_items ENABLE TRIGGER USER;
END $$;

SELECT demo.rebuild_sample_orders();
SELECT cron.schedule('demo-rebuild-sample-orders', '5 19 * * *', 'SELECT demo.rebuild_sample_orders()');  -- 00:05 in Pakistan
