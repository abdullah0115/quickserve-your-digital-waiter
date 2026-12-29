// Checks the ai-agent function on the TEST project. Usage: node scripts/ai-test/check.mjs run | ask "question" | security
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const env = Object.fromEntries(readFileSync(".env.test.local", "utf8").split(/\r?\n/).filter(Boolean).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
const BUSINESS = "a1000000-0000-4000-8000-000000000001";
const client = createClient(env.TEST_URL, env.TEST_ANON, { auth: { persistSession: false } });

async function call(body, token) {
  const t = Date.now();
  const res = await fetch(`${env.TEST_URL}/functions/v1/ai-agent`, {
    method: "POST", headers: { "Content-Type": "application/json", apikey: env.TEST_ANON, ...(token && { Authorization: `Bearer ${token}` }) }, body: JSON.stringify(body),
  });
  return { status: res.status, text: await res.text(), ms: Date.now() - t };
}
const { data, error } = await client.auth.signInWithPassword({ email: env.TEST_OWNER_EMAIL, password: env.TEST_OWNER_PASSWORD });
if (error) throw error;
const token = data.session.access_token;
const [mode, question] = process.argv.slice(2);

if (mode === "security") {
  const show = async (name, r) => { const x = await r; console.log(name, "->", x.status, x.text?.slice(0, 120)); };
  await show("no login", call({ business_id: BUSINESS }));
  await show("anon key as login", call({ business_id: BUSINESS }, env.TEST_ANON));
  await show("someone else's cafe", call({ business_id: "b1000000-0000-4000-8000-000000000001" }, token));
  await show("bad input", call({ business_id: BUSINESS, question: "x".repeat(301) }, token));
  const anon = createClient(env.TEST_URL, env.TEST_ANON, { auth: { persistSession: false } });
  for (const [who, c] of [["anon", anon], ["owner", client]]) {
    const a = await c.rpc("agent_missing_customers", { p_business_id: BUSINESS });
    console.log(who, "| tool RPC:", a.error?.code ?? "ALLOWED");
  }
} else {
  const r = await call({ business_id: BUSINESS, ...(question && { question }) }, token);
  console.log(r.status, `${r.ms} ms`);
  const out = JSON.parse(r.text);
  for (const step of out.steps ?? []) console.log("STEP", step.tool, JSON.stringify(step.args), "->", JSON.stringify(step.result).slice(0, 260));
  console.log(JSON.stringify({ ...out, steps: undefined }, null, 1));
}
