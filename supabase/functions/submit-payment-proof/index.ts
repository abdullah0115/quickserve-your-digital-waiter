// Supabase Edge Function: submit-payment-proof
//
// The only way a customer can say "I've paid online": they must attach a
// screenshot of the payment. Called from the bill card on the order status
// page (src/components/billing/CustomerBillCard.tsx) with multipart form data:
//   business_slug, order_id, method, file
//
// What this function guarantees, in order:
//   1. Per-IP rate limit (the database can't see the client's IP).
//   2. The order exists for that restaurant, isn't paid/cancelled/already
//      claimed, the method is one of the restaurant's own accounts, and the
//      order has fewer than 3 screenshots (payment_proof_check).
//   3. The file really is a JPEG/PNG/WebP (checked from its bytes, not from
//      the name or content-type the browser claims) and is at most 3 MB.
//   4. The exact same image hasn't been used for this restaurant before.
//   5. The file goes into the PRIVATE payment-proofs bucket under
//      <business_id>/<order_id>/<random>.<ext>; the path is never chosen by
//      the client.
//   6. record_payment_proof re-checks everything under a row lock, stores the
//      proof and marks the order "claimed" (never "paid" - staff decide).
//   7. Expired screenshots (older than 30 days) are swept on the way out.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.6";
import { z } from "https://esm.sh/zod@3.23.8";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const MAX_BYTES = 3 * 1024 * 1024;
const MIN_BYTES = 1024;

// Mirrors the account types in src/lib/payments.ts (cash is not an online method).
const fieldsSchema = z.object({
  business_slug: z.string().trim().min(1).max(100),
  order_id: z.string().uuid(),
  method: z.enum(["raast", "easypaisa", "jazzcash", "bank_transfer", "other"]),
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

/** Detect the real image type from the file's first bytes. */
function sniffImage(b: Uint8Array): { ext: string; mime: string } | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: "jpg", mime: "image/jpeg" };
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (b.length >= 8 && png.every((v, i) => b[i] === v)) return { ext: "png", mime: "image/png" };
  const ascii = (from: number, to: number) => String.fromCharCode(...b.slice(from, to));
  if (b.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return { ext: "webp", mime: "image/webp" };
  return null;
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest)).map((x) => x.toString(16).padStart(2, "0")).join("");
}

// Postgres RAISE EXCEPTION messages written for customers are safe to show;
// anything else becomes a generic message (no internal details leak out).
const FRIENDLY = [
  "Order not found", "This order was cancelled", "This order is already paid",
  "Your screenshot was already sent", "This restaurant is not taking online payments",
  "Unsupported payment method", "Too many screenshots", "Too many attempts",
  "This screenshot was already used",
];
function friendly(message: string | undefined): string {
  if (message && FRIENDLY.some((f) => message.startsWith(f))) return message;
  return "Couldn't send your screenshot. Please try again or pay at the counter.";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS_HEADERS });
  if (req.method !== "POST") return respond({ error: "Method not allowed" }, 405);

  // Reject oversized bodies before reading them into memory.
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > MAX_BYTES + 64 * 1024) return respond({ error: "The screenshot is too large (max 3 MB)." });

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return respond({ error: "Invalid upload" });
  }

  const parsed = fieldsSchema.safeParse({
    business_slug: form.get("business_slug"),
    order_id: form.get("order_id"),
    method: form.get("method"),
  });
  if (!parsed.success) return respond({ error: "Invalid input" });
  const { business_slug, order_id, method } = parsed.data;

  const file = form.get("file");
  if (!(file instanceof File)) return respond({ error: "Please attach the payment screenshot." });
  if (file.size > MAX_BYTES) return respond({ error: "The screenshot is too large (max 3 MB)." });
  if (file.size < MIN_BYTES) return respond({ error: "That file doesn't look like a screenshot." });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = sniffImage(bytes);
  if (!kind) return respond({ error: "Please upload a JPG, PNG or WebP image." });

  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  try {
    // Loose per-IP ceiling (cafe wifi and mobile CGNAT share IPs); the tight
    // limits are per order inside the database.
    const ip = getClientIp(req);
    const { data: ipOk, error: rateErr } = await supabase.rpc("check_rate_limit", {
      p_bucket_key: `payment_proof:ip:${ip}`,
      p_max_hits: 30,
      p_window_seconds: 3600,
    });
    if (rateErr) throw rateErr;
    if (!ipOk) return respond({ error: "Too many attempts. Please wait a while or pay at the counter." }, 429);

    const { data: businessId, error: checkErr } = await supabase.rpc("payment_proof_check", {
      p_business_slug: business_slug,
      p_order_id: order_id,
      p_method: method,
    });
    if (checkErr || !businessId) return respond({ error: friendly(checkErr?.message) });

    const hash = await sha256Hex(bytes);
    const { data: dup, error: dupErr } = await supabase
      .from("payment_proofs").select("id").eq("business_id", businessId).eq("sha256", hash).maybeSingle();
    if (dupErr) throw dupErr;
    if (dup) {
      return respond({ error: "This screenshot was already used for another payment. Please upload the screenshot of this payment." });
    }

    const path = `${businessId}/${order_id}/${crypto.randomUUID()}.${kind.ext}`;
    const { error: upErr } = await supabase.storage
      .from("payment-proofs")
      .upload(path, bytes, { contentType: kind.mime, upsert: false });
    if (upErr) throw upErr;

    const { error: recErr } = await supabase.rpc("record_payment_proof", {
      p_business_slug: business_slug,
      p_order_id: order_id,
      p_method: method,
      p_storage_path: path,
      p_sha256: hash,
    });
    if (recErr) {
      await supabase.storage.from("payment-proofs").remove([path]);
      return respond({ error: friendly(recErr.message) });
    }

    await sweepExpired(supabase);
    return respond({ data: { ok: true } });
  } catch (err) {
    console.error("submit-payment-proof error:", err);
    return respond({ error: friendly(undefined) });
  }
});

// Storage objects can't be deleted from SQL, so the 30-day retention runs
// here, a small batch per upload. Failures are logged, never shown.
// deno-lint-ignore no-explicit-any
async function sweepExpired(supabase: any) {
  try {
    const { data, error } = await supabase.rpc("expired_payment_proofs", { p_limit: 50 });
    if (error || !data?.length) return;
    const rows = data as { id: string; storage_path: string }[];
    const { error: rmErr } = await supabase.storage.from("payment-proofs").remove(rows.map((r) => r.storage_path));
    if (rmErr) throw rmErr;
    await supabase.rpc("mark_payment_proofs_deleted", { p_ids: rows.map((r) => r.id) });
  } catch (err) {
    console.error("submit-payment-proof sweep error:", err);
  }
}
