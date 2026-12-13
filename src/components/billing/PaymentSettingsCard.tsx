import { useEffect, useState } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ImageUploadField } from "@/components/ImageUploadField";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { firstZodError } from "@/lib/validation";
import {
  ACCOUNT_NUMBER_HINT, ACCOUNT_TYPES, PAYMENT_METHOD_LABEL, paymentSettingsSchema,
  type AccountType, type PaymentAccount,
} from "@/lib/payments";

const emptyAccount = (): PaymentAccount => ({ type: "easypaisa", account_title: "", account_number: "", bank_name: "" });

export function PaymentSettingsCard({ businessId }: { businessId: string }) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [enabled, setEnabled] = useState(true);
  const [accounts, setAccounts] = useState<PaymentAccount[]>([]);
  const [qrImageUrl, setQrImageUrl] = useState<string | null>(null);
  const [instructions, setInstructions] = useState("");

  useEffect(() => {
    supabase.from("business_payment_settings")
      .select("accounts, qr_image_url, instructions, online_payments_enabled")
      .eq("business_id", businessId).maybeSingle()
      .then(({ data, error }) => {
        if (error) toast.error(error.message);
        if (data) {
          setEnabled(data.online_payments_enabled);
          setAccounts(Array.isArray(data.accounts) ? (data.accounts as unknown as PaymentAccount[]) : []);
          setQrImageUrl(data.qr_image_url);
          setInstructions(data.instructions ?? "");
        }
        setLoading(false);
      });
  }, [businessId]);

  const update = (i: number, patch: Partial<PaymentAccount>) =>
    setAccounts((cur) => cur.map((a, idx) => (idx === i ? { ...a, ...patch } : a)));

  const save = async () => {
    const parsed = paymentSettingsSchema.safeParse({
      online_payments_enabled: enabled,
      accounts: accounts.map((a) => ({ ...a, bank_name: a.type === "bank_transfer" ? a.bank_name : "" })),
      qr_image_url: qrImageUrl,
      instructions,
    });
    if (!parsed.success) return toast.error(firstZodError(parsed));
    setSaving(true);
    const { error } = await supabase.from("business_payment_settings").upsert({
      business_id: businessId,
      online_payments_enabled: parsed.data.online_payments_enabled,
      accounts: parsed.data.accounts.map(({ bank_name, ...a }) => (bank_name ? { ...a, bank_name } : a)),
      qr_image_url: parsed.data.qr_image_url,
      instructions: parsed.data.instructions || null,
    });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success("Payment details saved");
  };

  return (
    <Card className="mt-6"><CardContent className="p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold">Payments</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Customers see these accounts on their bill and pay straight to you. Money never goes through QuickWaiterz.
            When a customer taps "I've paid", check your app or SMS, then confirm on Live Orders.
          </p>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <Switch checked={enabled} onCheckedChange={setEnabled} /> Show on bill
        </label>
      </div>

      {loading ? <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div> : (
        <div className="mt-5 space-y-4">
          {accounts.map((a, i) => (
            <div key={i} className="space-y-3 rounded-xl border p-4">
              <div className="flex items-center gap-2">
                <Select value={a.type} onValueChange={(v) => update(i, { type: v as AccountType })}>
                  <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {ACCOUNT_TYPES.map((t) => <SelectItem key={t} value={t}>{PAYMENT_METHOD_LABEL[t]}</SelectItem>)}
                  </SelectContent>
                </Select>
                <Button size="icon" variant="ghost" className="ml-auto" aria-label="Remove account"
                  onClick={() => setAccounts((cur) => cur.filter((_, idx) => idx !== i))}>
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label>Account title</Label>
                  <Input className="mt-1.5" value={a.account_title} maxLength={60} placeholder="Name on the account"
                    onChange={(e) => update(i, { account_title: e.target.value })} />
                </div>
                <div>
                  <Label>Number</Label>
                  <Input className="mt-1.5 font-mono" value={a.account_number} maxLength={40} placeholder={ACCOUNT_NUMBER_HINT[a.type]}
                    onChange={(e) => update(i, { account_number: e.target.value })} />
                </div>
                {a.type === "bank_transfer" && (
                  <div className="sm:col-span-2">
                    <Label>Bank name</Label>
                    <Input className="mt-1.5" value={a.bank_name ?? ""} maxLength={60} placeholder="e.g. Meezan Bank"
                      onChange={(e) => update(i, { bank_name: e.target.value })} />
                  </div>
                )}
              </div>
            </div>
          ))}
          {accounts.length < 6 && (
            <Button variant="outline" onClick={() => setAccounts((cur) => [...cur, emptyAccount()])}>
              <Plus className="mr-1 h-4 w-4" /> Add account
            </Button>
          )}

          <div>
            <Label>Payment QR code (optional)</Label>
            <p className="mb-2 text-xs text-muted-foreground">Upload the Raast / Easypaisa / JazzCash QR from your app so customers can scan it.</p>
            <div className="max-w-[220px]">
              <ImageUploadField businessId={businessId} value={qrImageUrl} onChange={setQrImageUrl} aspect="aspect-square" />
            </div>
          </div>

          <div>
            <Label>Note for customers (optional)</Label>
            <Textarea className="mt-1.5" rows={2} maxLength={300} value={instructions}
              placeholder="e.g. Please show the payment message to your waiter."
              onChange={(e) => setInstructions(e.target.value)} />
          </div>

          <Button onClick={save} disabled={saving} className="bg-primary text-primary-foreground hover:bg-primary-hover">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save payment details"}
          </Button>
        </div>
      )}
    </CardContent></Card>
  );
}
