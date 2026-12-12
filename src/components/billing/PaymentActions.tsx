import { useState } from "react";
import { BadgeCheck, ChevronDown, Loader2, RotateCcw, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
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
        <Wallet className="h-3.5 w-3.5" /> Paid online? Confirm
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

  const settle = async (method: PaymentMethod) => {
    setBusy(true);
    const { error } = await supabase.rpc("settle_order_payment", { p_order_id: order.id, p_method: method });
    setBusy(false);
    if (error) return toast.error(error.message);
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
    onChanged?.({ payment_status: "unpaid", payment_method: null });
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
    return (
      <div className={cn("space-y-2 rounded-lg border border-accent/50 bg-accent/10 p-2.5", className)}>
        <p className="text-xs leading-snug">
          Customer says they paid by <strong>{PAYMENT_METHOD_LABEL[method]}</strong>. Check your {PAYMENT_METHOD_LABEL[method]} app or SMS before confirming.
        </p>
        <div className="flex gap-2">
          <Button size="sm" className="flex-1 bg-status-ready text-white hover:opacity-90" disabled={busy} onClick={() => settle(method)}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Received"}
          </Button>
          <Button size="sm" variant="outline" className="flex-1" disabled={busy} onClick={reset}>Not received</Button>
        </div>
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
