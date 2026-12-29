// Sets up the TEST project (never production): owner login + sample cafe SQL.
// Reads .env.test.local (git-ignored). Writes .temp seed SQL with the owner's id.
import { randomBytes } from "node:crypto";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const TEST_URL = "https://lhicgmugollqbmmslwmq.supabase.co";
const env = Object.fromEntries(readFileSync(".env.test.local", "utf8").split(/\r?\n/).filter(Boolean).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
if (env.TEST_URL !== TEST_URL) throw new Error("This script only runs on the test project");

const db = createClient(TEST_URL, env.TEST_SERVICE, { auth: { persistSession: false } });
const email = "owner@melbrew-demo.example";
const { data } = await db.auth.admin.listUsers();
let user = data.users.find((u) => u.email === email);
if (!user) {
  const password = randomBytes(9).toString("base64url");
  const created = await db.auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error) throw created.error;
  user = created.data.user;
  appendFileSync(".env.test.local", `TEST_OWNER_EMAIL=${email}\nTEST_OWNER_PASSWORD=${password}\n`);
}
writeFileSync("supabase/.temp/seed.sql", readFileSync("scripts/ai-test/seed.sql", "utf8").replaceAll(":OWNER_ID", user.id));
console.log("Now run supabase/.temp/seed.sql on the test project");
