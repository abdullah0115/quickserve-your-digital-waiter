import { z } from "zod";

// Mirrors the CHECK constraints in
// supabase/migrations/20261212010000_bill_and_payments.sql and
// 20261213000000_payment_proofs.sql — keep in sync.
export const PAYMENT_METHODS = ["cash", "card", "raast", "easypaisa", "jazzcash", "bank_transfer", "other"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const ACCOUNT_TYPES = ["raast", "easypaisa", "jazzcash", "bank_transfer", "other"] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

export type PaymentStatus = "unpaid" | "claimed" | "paid";

export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  cash: "Cash",
  card: "Card",
  raast: "Raast",
  easypaisa: "Easypaisa",
  jazzcash: "JazzCash",
  bank_transfer: "Bank transfer",
  other: "Online",
};

export const ACCOUNT_NUMBER_HINT: Record<AccountType, string> = {
  raast: "Raast ID (usually your mobile number) or IBAN",
  easypaisa: "Easypaisa mobile number",
  jazzcash: "JazzCash mobile number",
  bank_transfer: "IBAN or account number",
  other: "Account number",
};

export const paymentAccountSchema = z.object({
  type: z.enum(ACCOUNT_TYPES),
  account_title: z.string().trim().min(1, "Account title is required").max(60, "Account title is too long"),
  account_number: z
    .string()
    .trim()
    .min(3, "Account number is too short")
    .max(40, "Account number is too long")
    .regex(/^[A-Za-z0-9 +@._-]+$/, "Account number can only contain letters, numbers, spaces and + @ . _ -"),
  bank_name: z.string().trim().max(60, "Bank name is too long").optional().or(z.literal("")),
});
export type PaymentAccount = z.infer<typeof paymentAccountSchema>;

export const paymentSettingsSchema = z.object({
  online_payments_enabled: z.boolean(),
  accounts: z.array(paymentAccountSchema).max(6, "You can add up to 6 accounts"),
  qr_image_url: z.string().url().startsWith("https://").max(500).nullable(),
  instructions: z.string().trim().max(300, "Instructions are too long (300 characters max)"),
});

export interface OrderBill {
  order_id: string;
  token_number: number;
  order_status: "pending" | "preparing" | "ready" | "completed" | "cancelled";
  lines: Array<{ name: string; price: number; quantity: number }>;
  subtotal: number;
  discount: number;
  service_charge: number;
  total: number;
  payment_status: PaymentStatus;
  payment_method: PaymentMethod | null;
  paid_at: string | null;
  bill_requested_at: string | null;
  payment_claimed_at: string | null;
  /** Customer tapped "Cash" and staff have been told to collect. */
  cash_requested: boolean;
  /** Screenshots this order can still upload (max 3). */
  proofs_left: number;
  payment_options: {
    accounts: PaymentAccount[];
    qr_image_url: string | null;
    instructions: string | null;
  } | null;
}

export const formatPkr = (amount: number) => `PKR ${Math.max(Number(amount) || 0, 0).toLocaleString()}`;
