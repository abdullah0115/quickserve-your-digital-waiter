// TEST PROJECT ONLY. Puts fresh mock orders on tables 2 to 6 (table 1 stays free
// for the real phone order). Run it again before every demo.
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const TEST_URL = "https://lhicgmugollqbmmslwmq.supabase.co";
const BUSINESS = "a1000000-0000-4000-8000-000000000001";
const env = Object.fromEntries(readFileSync(".env.test.local", "utf8").split(/\r?\n/).filter(Boolean).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
if (env.TEST_URL !== TEST_URL) throw new Error("This script only runs on the test project");
const db = createClient(TEST_URL, env.TEST_SERVICE, { auth: { persistSession: false } });

const ORDERS = [
  { table: "2", name: "Usman", status: "ready", items: { "Cappuccino": 2, "Butter Croissant": 2 } },
  { table: "3", name: "Ayesha", status: "preparing", items: { "Melbrew Smash Burger": 2, "Parmesan Herb Fries": 1, "Mint Margarita": 2 } },
  { table: "4", name: "Hamza", status: "preparing", items: { "BBQ Chicken Pizza": 1, "Lemon Iced Tea": 2 } },
  { table: "5", name: "Zainab", status: "pending", items: { "Iced Spanish Latte": 1, "Blueberry Cheesecake": 1 } },
  { table: "6", name: "Fahad", status: "pending", items: { "Hot Honey Wings (6 pcs)": 2, "Spanish Latte": 1 } },
];

async function must(query) {
  const { data, error } = await query;
  if (error) throw error;
  return data;
}

// Remove the mock orders of the last demo. Real phone orders and the 8-week history stay.
await must(db.from("orders").delete().eq("business_id", BUSINESS).in("customer_name", ORDERS.map((o) => o.name)));

const menu = await must(db.from("menu_items").select("id,name").eq("business_id", BUSINESS));
const tables = await must(db.from("qr_codes").select("id,table_number").eq("business_id", BUSINESS));

for (const { table, name, status, items } of ORDERS) {
  // The same function the customer's phone calls.
  const { data } = await must(db.functions.invoke("create-order", {
    body: {
      business_slug: "melbrew-ai", customer_name: name, order_type: "dine_in",
      qr_code_id: tables.find((t) => t.table_number === table).id,
      items: Object.entries(items).map(([dish, quantity]) => ({ menu_item_id: menu.find((m) => m.name === dish).id, quantity })),
    },
  })).then((reply) => { if (reply.error) throw new Error(`Table ${table}: ${reply.error}`); return reply; });
  if (status !== "pending") await must(db.from("orders").update({ status }).eq("id", data.id ?? data.order_id));
  console.log(`Table ${table}: ${name}, ${status}`);
}
