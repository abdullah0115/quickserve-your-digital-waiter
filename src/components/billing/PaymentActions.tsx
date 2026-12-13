import { useEffect, useState, type ReactNode } from "react";
import { formatDistanceToNowStrict } from "date-fns";
import { BadgeCheck, Banknote, ChevronDown, ImageIcon, Loader2, RotateCcw, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { PAYMENT_METHOD_LABEL, type OrderBill, type PaymentMethod, type PaymentStatus } from "@/lib/payments";
import { getAutoPrintOnPaid, printBill } from "@/lib/billPrint";

export interface PayableOrder {
  id: string;
  token_number: number;
  customer_name: string;
  table_number: string | null;
  created_at: string;
  status: string;
  payment_status: PaymentStatus;
  payment_method: PaymentMethod | null;
  bill_requested_at: string | null;
  payment_claimed_at: string | null;
  payment_proof_id: string | null;
}

const SETTLE_METHODS: PaymentMethod[] = ["cash", "card", "easypaisa", "jazzcash", "raast", "bank_transfer"];

export function PaymentBadge({ order, className }: { order: Pick<PayableOrder, "payment_status" | "payment_method" | "bill_requested_at">; className?: string }) {
  if (order.payment_status === "paid") {
    return (
      <span className={cn("inline-flex items-center gap-1 rounded-full bg-status-ready/15 px-2 py-0.5 text-xs font-medium text-status-ready", className)}>
        <BadgeCheck className="h-3.5 w-3.5" /> Paid{order.payment_method ? ` · ${PAYMENT_METHOD_LABEL[order.payment_method]}` : ""}
      </span>
    );
  }
  if (order.payment_status === "claimed") {
    return (
      <span className={cn("inline-flex items-center gap-1 rounded-full bg-accent/20 px-2 py-0.5 text-xs font-semibold text-accent-foreground", className)}>
        <Wallet className="h-3.5 w-3.5" /> Check screenshot
      </span>
    );
  }
  if (order.payment_method === "cash") {
    return (
      <span className={cn("inline-flex items-center gap-1 rounded-full bg-status-preparing/15 px-2 py-0.5 text-xs font-semibold text-status-preparing", className)}>
        <Banknote className="h-3.5 w-3.5" /> Collect cash
      </span>
    );
  }
  if (order.bill_requested_at) {
    return (
      <span className={cn("inline-flex items-center gap-1 rounded-full bg-status-preparing/15 px-2 py-0.5 text-xs font-semibold text-status-preparing", className)}>
        Bill requested
      </span>
    );
  }
  return (
    <span className={cn("inline-flex items-center rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground", className)}>
      Unpaid
    </span>
  );
}

/** "4 minutes" since a timestamp, refreshed every 30s so a pending claim visibly ages. */
function useSince(iso: string | null): string | null {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!iso) return;
    const t = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(t);
  }, [iso]);
  return iso ? formatDistanceToNowStrict(new Date(iso)) : null;
}

/**
 * Shows the customer's payment screenshot. The file sits in the private
 * payment-proofs bucket; storage RLS lets only this restaurant's members
 * create a signed URL, and the URL expires after 5 minutes.
 */
function ProofDialog({ proofId, open, onOpenChange, footer }: { proofId: string; open: boolean; onOpenChange: (v: boolean) => void; footer: ReactNode }) {
  const [url, setUrl] = useState<string | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "gone" | "error">("loading");

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setState("loading");
    setUrl(null);
    (async () => {
      const { data: proof, error } = await supabase
        .from("payment_proofs").select("storage_path, file_deleted_at").eq("id", proofId).maybeSingle();
      if (cancelled) return;
      if (error || !proof) return setState("error");
      if (proof.file_deleted_at) return setState("gone");
      const { data: signed, error: signErr } = await supabase.storage.from("payment-proofs").createSignedUrl(proof.storage_path, 300);
      if (cancelled) return;
      if (signErr || !signed) return setState("error");
      setUrl(signed.signedUrl);
      setState("ready");
    })();
    return () => { cancelled = true; };
  }, [open, proofId]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Payment screenshot</DialogTitle>
          <DialogDescription>
            A screenshot can be faked. Open your own Easypaisa, JazzCash or bank app and check the money actually arrived (same amount, time and transaction ID) before you tap Received.
          </DialogDescription>
        </DialogHeader>
        <div className="flex min-h-48 items-center justify-center rounded-lg border bg-muted/40">
          {state === "loading" && <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />}
          {state === "ready" && url && <img src={url} alt="Customer's payment screenshot" className="max-h-[60vh] w-auto rounded-lg" />}
          {state === "gone" && <p className="p-6 text-center text-sm text-muted-foreground">This screenshot was deleted after 30 days.</p>}
          {state === "error" && <p className="p-6 text-center text-sm text-muted-foreground">Couldn't load the screenshot. Please try again.</p>}
        </div>
        {footer}
      </DialogContent>
    </Dialog>
  );
}

async function printPaidBill(order: PayableOrder, business: { name: string; slug: string }) {
  const { data } = await supabase.rpc("get_order_bill", { p_business_slug: business.slug, p_order_id: order.id });
  const bill = data as unknown as OrderBill | null;
  if (!bill) return;
  printBill({
    businessName: business.name,
    tokenNumber: order.token_number,
    createdAt: order.created_at,
    customerName: order.customer_name,
    tableNumber: order.table_number,
    lines: bill.lines,
    discount: Number(bill.discount) || 0,
    serviceCharge: Number(bill.service_charge) || 0,
    paymentStatus: bill.payment_status,
    paymentMethod: bill.payment_method,
  });
}

interface PaymentActionsProps {
  order: PayableOrder;
  business: { name: string; slug: string };
  onChanged?: (patch: Partial<PayableOrder> & { status?: string }) => void;
  allowUndo?: boolean;
  className?: string;
}

export function PaymentActions({ order, business, onChanged, allowUndo = false, className }: PaymentActionsProps) {
  const [busy, setBusy] = useState(false);
  const [proofOpen, setProofOpen] = useState(false);
  const claimedFor = useSince(order.payment_status === "claimed" ? order.payment_claimed_at : null);

  const settle = async (method: PaymentMethod) => {
    setBusy(true);
    const { error } = await supabase.rpc("settle_order_payment", { p_order_id: order.id, p_method: method });
    setBusy(false);
    if (error) return toast.error(error.message);
    setProofOpen(false);
    toast.success(`Order #${order.token_number} paid · ${PAYMENT_METHOD_LABEL[method]}`);
    onChanged?.({
      payment_status: "paid",
      payment_method: method,
      ...(order.status === "ready" ? { status: "completed" } : {}),
    });
    if (getAutoPrintOnPaid()) void printPaidBill(order, business);
  };

  const reset = async () => {
    setBusy(true);
    const { error } = await supabase.rpc("reset_order_payment", { p_order_id: order.id });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success(order.payment_status === "claimed" ? "Marked as not received" : "Payment undone");
    setProofOpen(false);
    onChanged?.({ payment_status: "unpaid", payment_method: null, payment_proof_id: null, payment_claimed_at: null });
  };

  if (order.status === "cancelled") return null;

  if (order.payment_status === "paid") {
    return allowUndo ? (
      <Button size="sm" variant="ghost" disabled={busy} onClick={reset} className={cn("text-muted-foreground", className)}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <><RotateCcw className="mr-1 h-3.5 w-3.5" /> Undo payment</>}
      </Button>
    ) : null;
  }

  if (order.payment_status === "claimed" && order.payment_method) {
    const method = order.payment_method;
    const decide = (
      <div className="flex gap-2">
        <Button size="sm" className="flex-1 bg-status-ready text-white hover:opacity-90" disabled={busy} onClick={() => settle(method)}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Received"}
        </Button>
        <Button size="sm" variant="outline" className="flex-1" disabled={busy} onClick={reset}>Not received</Button>
      </div>
    );
    return (
      <div className={cn("space-y-2 rounded-lg border border-accent/50 bg-accent/10 p-2.5", className)}>
        <p className="text-xs leading-snug">
          Customer sent a <strong>{PAYMENT_METHOD_LABEL[method]}</strong> screenshot{claimedFor ? <> · waiting <strong>{claimedFor}</strong></> : null}.
          Check your {PAYMENT_METHOD_LABEL[method]} app or SMS before confirming.
        </p>
        {order.payment_proof_id && (
          <Button size="sm" variant="outline" className="w-full bg-card" onClick={() => setProofOpen(true)}>
            <ImageIcon className="mr-1.5 h-4 w-4" /> View screenshot
          </Button>
        )}
        {decide}
        {order.payment_proof_id && (
          <ProofDialog proofId={order.payment_proof_id} open={proofOpen} onOpenChange={setProofOpen} footer={decide} />
        )}
      </div>
    );
  }

  if (order.payment_method === "cash") {
    return (
      <div className={cn("flex gap-2", className)}>
        <Button size="sm" className="flex-1 bg-status-ready text-white hover:opacity-90" disabled={busy} onClick={() => settle("cash")}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <><Banknote className="mr-1.5 h-4 w-4" /> Cash received</>}
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm" variant="outline" disabled={busy} aria-label="Paid another way"><ChevronDown className="h-4 w-4" /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuLabel>Paid another way</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {SETTLE_METHODS.filter((m) => m !== "cash").map((m) => (
              <DropdownMenuItem key={m} onSelect={() => settle(m)}>{PAYMENT_METHOD_LABEL[m]}</DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="outline" disabled={busy} className={cn("w-full", className)}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <><Wallet className="mr-1.5 h-4 w-4" /> Mark paid <ChevronDown className="ml-auto h-4 w-4 opacity-60" /></>}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuLabel>Paid by</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {SETTLE_METHODS.map((m) => (
          <DropdownMenuItem key={m} onSelect={() => settle(m)}>{PAYMENT_METHOD_LABEL[m]}</DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
