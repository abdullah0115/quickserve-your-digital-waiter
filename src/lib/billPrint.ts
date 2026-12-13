import { format } from "date-fns";
import { PAYMENT_METHOD_LABEL, formatPkr, type PaymentMethod, type PaymentStatus } from "@/lib/payments";

export interface PrintableBill {
  businessName: string;
  tokenNumber: number;
  createdAt: string;
  customerName: string;
  tableNumber: string | null;
  lines: Array<{ name: string; price: number; quantity: number }>;
  discount: number;
  serviceCharge: number;
  note?: string | null;
  paymentStatus?: PaymentStatus;
  paymentMethod?: PaymentMethod | null;
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

export function billTotals(bill: Pick<PrintableBill, "lines" | "discount" | "serviceCharge">) {
  const subtotal = bill.lines.reduce((sum, l) => sum + Number(l.price) * Number(l.quantity), 0);
  return { subtotal, total: Math.max(subtotal - bill.discount + bill.serviceCharge, 0) };
}

// Plain HTML rather than a PDF: it flows to any length (no cut-off on big
// tables), prints on an 80mm thermal roll or A4 alike, and with Chrome's
// --kiosk-printing flag a counter PC prints it with no dialog at all.
export function buildReceiptHtml(bill: PrintableBill): string {
  const { subtotal, total } = billTotals(bill);
  const row = (left: string, right: string, cls = "") =>
    `<tr class="${cls}"><td>${left}</td><td class="r">${right}</td></tr>`;
  const paid =
    bill.paymentStatus === "paid"
      ? `<p class="c paid">PAID${bill.paymentMethod ? ` · ${esc(PAYMENT_METHOD_LABEL[bill.paymentMethod])}` : ""}</p>`
      : "";
  return `<!doctype html><html><head><meta charset="utf-8"><title>Bill #${bill.tokenNumber}</title>
<style>
  @page { size: 80mm auto; margin: 4mm; }
  * { box-sizing: border-box; }
  body { font: 12px/1.4 ui-monospace, Menlo, Consolas, monospace; color: #000; margin: 0; width: 72mm; }
  h1 { font-size: 16px; text-align: center; margin: 0 0 2px; }
  .c { text-align: center; margin: 0; }
  .muted { color: #333; }
  table { width: 100%; border-collapse: collapse; margin-top: 6px; }
  td { padding: 1px 0; vertical-align: top; }
  .r { text-align: right; white-space: nowrap; padding-left: 6px; }
  .sep td { border-top: 1px dashed #000; padding-top: 4px; }
  .total td { font-weight: bold; font-size: 14px; border-top: 1px dashed #000; padding-top: 4px; }
  .paid { font-weight: bold; font-size: 14px; margin-top: 8px; border: 1px solid #000; padding: 2px; }
  .note { margin-top: 8px; white-space: pre-wrap; }
</style></head><body>
<h1>${esc(bill.businessName)}</h1>
<p class="c muted">Order bill · #${bill.tokenNumber}</p>
<p class="c muted">${esc(format(new Date(bill.createdAt), "MMM d, yyyy h:mm a"))}</p>
<p class="c muted">${esc(bill.customerName)} · ${bill.tableNumber ? `Table ${esc(bill.tableNumber)}` : "Takeaway"}</p>
<table>
${bill.lines.map((l) => row(`${Number(l.quantity)}× ${esc(String(l.name))}`, esc(formatPkr(Number(l.price) * Number(l.quantity))))).join("\n")}
${row("Subtotal", esc(formatPkr(subtotal)), "sep")}
${bill.discount > 0 ? row("Discount", `- ${esc(formatPkr(bill.discount))}`) : ""}
${bill.serviceCharge > 0 ? row("Service charge", esc(formatPkr(bill.serviceCharge))) : ""}
${row("Total", esc(formatPkr(total)), "total")}
</table>
${paid}
${bill.note ? `<p class="note">${esc(bill.note)}</p>` : ""}
<p class="c muted" style="margin-top:10px">Thank you!</p>
</body></html>`;
}

// Prints through a hidden iframe so no new tab or popup is needed — this is
// what lets "auto-print when paid" work after an async save.
export function printBill(bill: PrintableBill): void {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
  document.body.appendChild(frame);
  const doc = frame.contentDocument;
  if (!doc || !frame.contentWindow) {
    frame.remove();
    return;
  }
  doc.open();
  doc.write(buildReceiptHtml(bill));
  doc.close();
  const cleanup = () => setTimeout(() => frame.remove(), 1000);
  frame.contentWindow.addEventListener("afterprint", cleanup, { once: true });
  setTimeout(() => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    // Some browsers never fire afterprint for iframes.
    setTimeout(cleanup, 60_000);
  }, 50);
}

const AUTO_PRINT_KEY = "qw:autoPrintOnPaid";
export const getAutoPrintOnPaid = () => {
  try { return localStorage.getItem(AUTO_PRINT_KEY) === "1"; } catch { return false; }
};
export const setAutoPrintOnPaid = (on: boolean) => {
  try { localStorage.setItem(AUTO_PRINT_KEY, on ? "1" : "0"); } catch { /* private mode */ }
};
