import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { playNotificationSound, showBrowserNotification } from "@/lib/notificationSound";
import { formatPkr, type OrderBill } from "@/lib/payments";

/**
 * Called when one of the customer's orders turns "completed" — i.e. staff
 * served it and moved it to "To collect". If there's still something to pay,
 * tell the customer their bill is ready (toast + sound + phone notification).
 *
 * Returns false when there's nothing to pay (already paid, or a screenshot
 * is waiting for staff), so the caller can show its normal "Completed" alert.
 *
 * Reads the bill through get_order_bill, the same order-id point lookup the
 * bill card uses — no new access for guests.
 */
export async function alertBillDue(slug: string, orderId: string, tokenNumber: number, url: string): Promise<boolean> {
  try {
    const { data } = await supabase.rpc("get_order_bill", { p_business_slug: slug, p_order_id: orderId });
    const bill = data as unknown as OrderBill | null;
    if (!bill || bill.payment_status !== "unpaid" || bill.order_status === "cancelled") return false;

    const title = `Order #${tokenNumber} · Your bill is ready`;
    const body = `${formatPkr(bill.total)}. Tap to pay by cash or online.`;
    toast.info(title, { description: body, duration: 10_000 });
    void playNotificationSound();
    void showBrowserNotification(title, {
      body,
      icon: "/pwa-192x192.png",
      // Same tag = a repeat alert replaces the old one instead of stacking.
      tag: `bill-${orderId}`,
      data: { url },
    });
    return true;
  } catch {
    return false;
  }
}
