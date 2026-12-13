import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, BadgeCheck, Banknote, Check, Copy, Hourglass, ImageUp, Loader2, ReceiptText, Smartphone, Wallet } from "lucide-react";
import { format } from "date-fns";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { PAYMENT_METHOD_LABEL, formatPkr, type AccountType, type OrderBill } from "@/lib/payments";
import { prepareProofFile } from "@/lib/paymentProof";

interface CustomerBillCardProps {
  slug: string;
  orderId: string;
}

// Same capability as the status poll on this page: the order's own id.
// Polls slowly, only while visible, and stops for good once paid.
const POLL_MS = 8_000;

/*
 * The customer's bill on the order status page.
 *
 *   unpaid  -> "How would you like to pay?"  [Cash]  [Online]
 *     Cash   -> staff are alerted (request_cash_payment); a waiter collects.
 *     Online -> restaurant's own accounts, then the customer MUST attach a
 *               screenshot before "I've paid" works (submit-payment-proof).
 *   claimed -> waiting for staff to check their account and confirm.
 *   paid    -> done.
 *
 * Nothing here can mark an order paid; only staff can (settle_order_payment).
 */
export function CustomerBillCard({ slug, orderId }: CustomerBillCardProps) {
  const [bill, setBill] = useState<OrderBill | null>(null);
  const [mode, setMode] = useState<"choose" | "cash" | "online">("choose");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<number | null>(null);
  const [method, setMethod] = useState<AccountType | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const { data } = await supabase.rpc("get_order_bill", { p_business_slug: slug, p_order_id: orderId });
    const next = data as unknown as OrderBill | null;
    if (next) setBill(next);
    return next;
  }, [slug, orderId]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const tick = async () => {
      const latest = await load();
      if (stopped) return;
      const done = !latest || latest.payment_status === "paid" || latest.order_status === "cancelled";
      if (!done) timer = setTimeout(() => { if (document.visibilityState === "visible") void tick(); else timer = undefined; }, POLL_MS);
    };
    void tick();
    const onVisible = () => {
      if (document.visibilityState !== "visible" || stopped) return;
      if (timer) clearTimeout(timer);
      void tick();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);

  // A customer who already chose cash lands back on that screen.
  useEffect(() => {
    if (bill?.cash_requested && mode === "choose") setMode("cash");
  }, [bill?.cash_requested, mode]);

  // Free the preview image's memory when it changes or the card unmounts.
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  if (!bill || bill.order_status === "cancelled") return null;

  const options = bill.payment_options;
  const accounts = options?.accounts ?? [];
  const onlineMethods = Array.from(new Set(accounts.map((a) => a.type)));
  const canPayOnline = !!options && accounts.length > 0 && bill.proofs_left > 0;
  const chosenMethod = method ?? (onlineMethods.length === 1 ? onlineMethods[0] : null);
  const discount = Number(bill.discount) || 0;
  const service = Number(bill.service_charge) || 0;

  const payCash = async () => {
    setBusy(true);
    const { error } = await supabase.rpc("request_cash_payment", { p_business_slug: slug, p_order_id: orderId });
    setBusy(false);
    if (error) return toast.error(error.message);
    setMode("cash");
    void load();
  };

  const pickFile = (f: File | undefined) => {
    if (!f) return;
    if (!f.type.startsWith("image/")) return toast.error("Please choose a screenshot (an image).");
    setFile(f);
    setPreview(URL.createObjectURL(f));
  };

  const sendProof = async () => {
    if (!file || !chosenMethod) return;
    setBusy(true);
    try {
      const blob = await prepareProofFile(file);
      const form = new FormData();
      form.append("business_slug", slug);
      form.append("order_id", orderId);
      form.append("method", chosenMethod);
      form.append("file", blob, "payment-screenshot");
      const { data, error } = await supabase.functions.invoke("submit-payment-proof", { body: form });
      const message = error ? "Couldn't send your screenshot. Please try again." : (data as { error?: string } | null)?.error;
      if (message) {
        toast.error(message);
        return;
      }
      toast.success("Screenshot sent. The restaurant will confirm your payment.");
      setFile(null);
      setPreview(null);
      void load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't send your screenshot.");
    } finally {
      setBusy(false);
    }
  };

  const copy = async (text: string, i: number) => {
    try {
      await navigator.clipboard.writeText(text.replace(/\s+/g, ""));
      setCopied(i);
      setTimeout(() => setCopied((c) => (c === i ? null : c)), 2000);
    } catch {
      toast.error("Couldn't copy. Please note the number down.");
    }
  };

  return (
    <div className="mb-5 rounded-2xl border bg-muted/30 p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 font-semibold"><ReceiptText className="h-4 w-4" /> Your bill</h3>
        {bill.payment_status === "unpaid" && bill.order_status === "completed" && (
          <span className="inline-flex items-center gap-1 rounded-full bg-accent/20 px-2.5 py-0.5 text-xs font-semibold text-accent-foreground">
            Ready to pay
          </span>
        )}
        {bill.payment_status === "paid" && (
          <span className="inline-flex items-center gap-1 rounded-full bg-status-ready/15 px-2.5 py-0.5 text-xs font-semibold text-status-ready">
            <BadgeCheck className="h-3.5 w-3.5" /> Paid
          </span>
        )}
      </div>

      <div className="space-y-1 text-sm">
        <div className="flex justify-between"><span className="text-muted-foreground">Subtotal</span><span className="font-mono">{formatPkr(bill.subtotal)}</span></div>
        {discount > 0 && <div className="flex justify-between"><span className="text-muted-foreground">Discount</span><span className="font-mono">- {formatPkr(discount)}</span></div>}
        {service > 0 && <div className="flex justify-between"><span className="text-muted-foreground">Service charge</span><span className="font-mono">{formatPkr(service)}</span></div>}
        <div className="flex justify-between border-t pt-2 text-base font-bold"><span>Total to pay</span><span className="font-mono">{formatPkr(bill.total)}</span></div>
      </div>

      {bill.payment_status === "paid" && (
        <p className="mt-3 text-sm text-muted-foreground">
          Paid{bill.payment_method ? ` by ${PAYMENT_METHOD_LABEL[bill.payment_method]}` : ""}
          {bill.paid_at ? ` at ${format(new Date(bill.paid_at), "h:mm a")}` : ""}. Thank you!
        </p>
      )}

      {bill.payment_status === "claimed" && (
        <div className="mt-4 flex items-start gap-2 rounded-xl border border-accent/40 bg-accent/10 p-3 text-sm">
          <Hourglass className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Screenshot sent{bill.payment_method ? ` for your ${PAYMENT_METHOD_LABEL[bill.payment_method]} payment` : ""}.
            The restaurant is checking their account and will confirm it here.
          </span>
        </div>
      )}

      {bill.payment_status === "unpaid" && mode === "choose" && (
        <div className="mt-5 border-t pt-4">
          <h4 className="mb-3 font-semibold">How would you like to pay?</h4>
          <div className={cn("grid gap-2", canPayOnline && "grid-cols-2")}>
            <Button variant="outline" className="h-auto flex-col gap-1 whitespace-normal py-3 text-center" disabled={busy} onClick={payCash}>
              {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Banknote className="h-5 w-5" />}
              <span className="font-semibold">Cash</span>
              <span className="text-xs font-normal text-muted-foreground">Pay the waiter</span>
            </Button>
            {canPayOnline && (
              <Button variant="outline" className="h-auto flex-col gap-1 whitespace-normal py-3 text-center" disabled={busy} onClick={() => setMode("online")}>
                <Smartphone className="h-5 w-5" />
                <span className="font-semibold">Online</span>
                <span className="text-xs font-normal leading-tight text-muted-foreground">Easypaisa, JazzCash or bank</span>
              </Button>
            )}
          </div>
          {!!options && accounts.length > 0 && bill.proofs_left === 0 && (
            <p className="mt-3 text-center text-xs text-muted-foreground">Online payment isn't available for this order any more. Please pay at the counter.</p>
          )}
        </div>
      )}

      {bill.payment_status === "unpaid" && mode === "cash" && (
        <div className="mt-5 border-t pt-4">
          {bill.cash_requested ? (
            <div className="flex items-start gap-2 rounded-xl border border-status-ready/30 bg-status-ready/10 p-3 text-sm">
              <Banknote className="mt-0.5 h-4 w-4 shrink-0 text-status-ready" />
              <span>Staff have been told. A waiter will come to collect <strong>{formatPkr(bill.total)}</strong> in cash.</span>
            </div>
          ) : (
            <Button className="w-full" disabled={busy} onClick={payCash}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <><Banknote className="mr-2 h-4 w-4" /> Pay with cash</>}
            </Button>
          )}
          {canPayOnline && (
            <button type="button" className="mt-3 w-full text-center text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" onClick={() => setMode("online")}>
              Pay online instead
            </button>
          )}
        </div>
      )}

      {bill.payment_status === "unpaid" && mode === "online" && canPayOnline && options && (
        <div className="mt-5 border-t pt-4">
          <button type="button" onClick={() => setMode(bill.cash_requested ? "cash" : "choose")} className="mb-3 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
            <ArrowLeft className="h-3.5 w-3.5" /> Other ways to pay
          </button>

          <h4 className="mb-1 flex items-center gap-2 font-semibold"><Wallet className="h-4 w-4" /> 1. Send the payment</h4>
          <p className="mb-3 text-xs text-muted-foreground">
            Send <strong className="text-foreground">{formatPkr(bill.total)}</strong> to {accounts.length > 1 ? "any of these accounts" : "this account"} from your banking, Easypaisa or JazzCash app.
          </p>
          <div className="space-y-2">
            {accounts.map((a, i) => (
              <div key={i} className="flex items-center gap-3 rounded-xl border bg-card p-3">
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {PAYMENT_METHOD_LABEL[a.type]}{a.bank_name ? ` · ${a.bank_name}` : ""}
                  </div>
                  <div className="break-all font-mono text-base font-semibold">{a.account_number}</div>
                  <div className="truncate text-xs text-muted-foreground">{a.account_title}</div>
                </div>
                <Button size="sm" variant="outline" onClick={() => copy(a.account_number, i)} aria-label={`Copy ${PAYMENT_METHOD_LABEL[a.type]} number`}>
                  {copied === i ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                </Button>
              </div>
            ))}
          </div>
          {options.qr_image_url && (
            <img src={options.qr_image_url} alt="Payment QR code" className="mx-auto mt-3 w-48 rounded-xl border bg-white p-2" loading="lazy" />
          )}
          {options.instructions && <p className="mt-3 whitespace-pre-wrap text-xs text-muted-foreground">{options.instructions}</p>}

          {onlineMethods.length > 1 && (
            <div className="mt-5">
              <h4 className="mb-2 font-semibold">2. Which one did you pay to?</h4>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Payment method">
                {onlineMethods.map((m) => (
                  <button
                    key={m}
                    type="button"
                    role="radio"
                    aria-checked={chosenMethod === m}
                    onClick={() => setMethod(m)}
                    className={cn(
                      "rounded-full border px-3 py-1.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      chosenMethod === m ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted",
                    )}
                  >
                    {PAYMENT_METHOD_LABEL[m]}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="mt-5">
            <h4 className="mb-1 font-semibold">{onlineMethods.length > 1 ? "3." : "2."} Upload the payment screenshot</h4>
            <p className="mb-3 text-xs text-muted-foreground">The screenshot from your app showing the amount, time and transaction ID. Staff check it against their account before confirming.</p>
            <input
              ref={fileInput}
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={(e) => { pickFile(e.target.files?.[0]); e.target.value = ""; }}
            />
            {preview ? (
              <div className="flex items-center gap-3 rounded-xl border bg-card p-2">
                <img src={preview} alt="Your payment screenshot" className="h-20 w-14 rounded-md object-cover" />
                <div className="min-w-0 flex-1 text-sm">
                  <div className="font-medium">Screenshot added</div>
                  <button type="button" className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground" onClick={() => fileInput.current?.click()}>Change</button>
                </div>
              </div>
            ) : (
              <Button variant="outline" className="w-full border-dashed" onClick={() => fileInput.current?.click()}>
                <ImageUp className="mr-2 h-4 w-4" /> Choose screenshot
              </Button>
            )}
          </div>

          <Button className="mt-4 w-full bg-primary text-primary-foreground hover:bg-primary-hover" disabled={busy || !file || !chosenMethod} onClick={sendProof}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "I've paid · send screenshot"}
          </Button>
          {!file && <p className="mt-2 text-center text-xs text-muted-foreground">Add the screenshot to continue.</p>}
          {file && !chosenMethod && <p className="mt-2 text-center text-xs text-muted-foreground">Choose which account you paid to.</p>}
        </div>
      )}

      {bill.payment_status === "unpaid" && !canPayOnline && mode !== "cash" && !options && (
        <p className="mt-3 text-center text-xs text-muted-foreground">You can also pay at the counter.</p>
      )}
    </div>
  );
}
