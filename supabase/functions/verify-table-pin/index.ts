// Supabase Edge Function: verify-table-pin
//
// Smart Table Security, customer side. The customer types the 4-digit PIN
// staff gave them; on success this returns the table session's access
// token, which Menu.tsx then sends with create-order / add-order-item.
// See supabase/migrations/20261205000000_smart_table_security.sql.
//
// Same shape as create-order (CORS, zod, service-role client). This is the
// only door to the verify_table_pin RPC (no anon/authenticated grant), so
// the per-IP limit below can't be bypassed. The limit that actually stops
// brute force is the per-session cap inside verify_table_pin (10 wrong
// PINs, then staff must issue a new one), which shared cafe/CGNAT IPs
// can't inflate.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.6";
import { z } from "https://esm.sh/zod@3.23.8";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// Mirrors src/lib/validation.ts's tablePinSchema.
const verifySchema = z.object({
  qr_code_id: z.string().uuid("Invalid table code"),
  pin: z.string().trim().regex(/^\d{4}$/, "Table PIN must be 4 digits"),
});

function respond(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
  });
}

function getClientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return "unknown";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return respond({ error: "Method not allowed" });
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return respond({ error: "Invalid JSON body" });
  }

  const parsed = verifySchema.safeParse(rawBody);
  if (!parsed.success) {
    return respond({ error: parsed.error.issues[0]?.message ?? "Invalid input" });
  }
  const body = parsed.data;

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // Loose on purpose (whole cafe shares one IP; each customer verifies
    // about once per visit). Only here to stop a scripted flood.
    const ip = getClientIp(req);
    const { data: ipOk, error: rateErr } = await supabase.rpc("check_rate_limit", {
      p_bucket_key: `verify_pin:ip:${ip}`,
      p_max_hits: 60,
      p_window_seconds: 600,
    });
    if (rateErr) throw rateErr;
    if (!ipOk) {
      return respond({ error: "Too many attempts — please wait a few minutes and try again." }, 429);
    }

    const { data, error } = await supabase.rpc("verify_table_pin", {
      p_qr_code_id: body.qr_code_id,
      p_pin: body.pin,
    });
    if (error) {
      return respond({ error: error.message });
    }
    const row = Array.isArray(data) ? data[0] : data;
    if (!row?.ok) {
      return respond({ error: row?.error ?? "Couldn't verify the table PIN" });
    }

    return respond({ data: { access_token: row.access_token, expires_at: row.expires_at } });
  } catch (err) {
    console.error("verify-table-pin error:", err);
    return respond({ error: err instanceof Error ? err.message : "Couldn't verify the table PIN" });
  }
});
