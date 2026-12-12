import { useCallback, useEffect, useState } from "react";
import { BadgeCheck, Check, Copy, Hourglass, Loader2, ReceiptText, Wallet } from "lucide-react";
import { format } from "date-fns";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { PAYMENT_METHOD_LABEL, formatPkr, type AccountType, type OrderBill } from "@/lib/payments";

interface CustomerBillCardProps {
  slug: string;
  orderId: string;
}

// Same capability as the status poll on this page: the order's own id.
// Polls slowly, only while visible, and stops for good once paid.
const POLL_MS = 8_000;

export function CustomerBillCard({ slug, orderId }: CustomerBillCardProps) {
  const [bill, setBill] = useState<OrderBill | null>(null);
  const [requesting, setRequesting] = useState(false);
  const [claiming, setClaiming] = useState<AccountType | null>(null);
  const [copied, setCopied] = useState<number | null>(null);

  const load = useCallback(async () => {
    const { data } = await supabase.rpc("get_order_bill", { p_business_slug: slug, p_order_id: orderId });
    if (data) setBill(data as unknown as OrderBill);
    return data as unknown as OrderBill | null;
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

  if (!bill || bill.order_status === "cancelled") return null;

  const requestBill = async () => {
    setRequesting(true);
    const { error } = await supabase.rpc("request_order_bill", { p_business_slug: slug, p_order_id: orderId });
    setRequesting(false);
    if (error) return toast.error(error.message);
    toast.success("Bill requested. Staff will be with you shortly.");
    void load();
  };

  const claim = async (method: AccountType) => {
    setClaiming(method);
    const { error } = await supabase.rpc("claim_order_payment", { p_business_slug: slug, p_order_id: orderId, p_method: method });
    setClaiming(null);
    if (error) return toast.error(error.message);
    toast.success("Thanks! The restaurant will confirm your payment.");
    void load();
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

  const options = bill.payment_options;
  const accounts = options?.accounts ?? [];
  const claimMethods = Array.from(new Set(accounts.map((a) => a.type)));
  const discount = Number(bill.discount) || 0;
  const service = Number(bill.service_charge) || 0;

  return (
    <div className="mb-5 rounded-2xl border bg-muted/30 p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 font-semibold"><ReceiptText className="h-4 w-4" /> Your bill</h3>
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
            Payment sent{bill.payment_method ? ` by ${PAYMENT_METHOD_LABEL[bill.payment_method]}` : ""}. Waiting for the restaurant to confirm it.
          </span>
        </div>
      )}

      {bill.payment_status === "unpaid" && (
        <>
          <Button
            variant="outline"
            className="mt-4 w-full"
            disabled={requesting || !!bill.bill_requested_at}
            onClick={requestBill}
          >
            {requesting ? <Loader2 className="h-4 w-4 animate-spin" />
              : bill.bill_requested_at ? <><Check className="mr-2 h-4 w-4" /> Bill requested</>
              : <><ReceiptText className="mr-2 h-4 w-4" /> Request bill</>}
          </Button>

          {options && accounts.length > 0 && (
            <div className="mt-5 border-t pt-4">
              <h4 className="mb-1 flex items-center gap-2 font-semibold"><Wallet className="h-4 w-4" /> Pay from your phone</h4>
              <p className="mb-3 text-xs text-muted-foreground">
                Send <strong className="text-foreground">{formatPkr(bill.total)}</strong> to {accounts.length > 1 ? "any of these accounts" : "this account"} from your banking, Easypaisa or JazzCash app, then tap the button below.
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

              <div className="mt-4 grid gap-2">
                {claimMethods.map((m) => (
                  <Button key={m} className="bg-primary text-primary-foreground hover:bg-primary-hover" disabled={!!claiming} onClick={() => claim(m)}>
                    {claiming === m ? <Loader2 className="h-4 w-4 animate-spin" /> : claimMethods.length > 1 ? `I've paid by ${PAYMENT_METHOD_LABEL[m]}` : "I've paid"}
                  </Button>
                ))}
              </div>
            </div>
          )}
          {(!options || accounts.length === 0) && (
            <p className="mt-3 text-center text-xs text-muted-foreground">Pay at the counter or to your waiter.</p>
          )}
        </>
      )}
    </div>
  );
}
