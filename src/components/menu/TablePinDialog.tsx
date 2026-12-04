import { useEffect, useState } from "react";
import { Loader2, Lock, RefreshCw } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { tablePinSchema } from "@/lib/validation";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  qrCodeId: string;
  tableNumber: string | null;
  // false = staff haven't activated this table yet, so there is no PIN to
  // enter. The dialog says so instead of letting the customer guess.
  sessionActive: boolean;
  onVerified: (token: string, expiresAt: string) => void;
  onRecheck: () => Promise<void>;
}

// Smart Table Security: the customer types the 4-digit PIN staff gave them.
// Verification happens server-side only (verify-table-pin edge function).
// Nothing here decides whether the PIN is right.
export function TablePinDialog({ open, onOpenChange, qrCodeId, tableNumber, sessionActive, onVerified, onRecheck }: Props) {
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [rechecking, setRechecking] = useState(false);

  useEffect(() => {
    if (!open) { setPin(""); setError(null); }
  }, [open]);

  const verify = async (value: string) => {
    const parsed = tablePinSchema.safeParse(value);
    if (!parsed.success) { setError(parsed.error.issues[0]?.message ?? "Enter the 4-digit PIN"); return; }
    setVerifying(true);
    setError(null);
    try {
      const { data, error: fnError } = await supabase.functions.invoke("verify-table-pin", {
        body: { qr_code_id: qrCodeId, pin: parsed.data },
      });
      if (fnError) throw fnError;
      if (data?.error) throw new Error(data.error);
      const result = data.data as { access_token: string; expires_at: string };
      onVerified(result.access_token, result.expires_at);
    } catch (err) {
      setPin("");
      setError(err instanceof Error ? err.message : "Couldn't verify the PIN — please try again.");
      // A wrong PIN can also mean staff just closed or re-issued the
      // table, so refresh the table state behind the dialog.
      onRecheck().catch(() => {});
    } finally {
      setVerifying(false);
    }
  };

  const recheck = async () => {
    setRechecking(true);
    try { await onRecheck(); } finally { setRechecking(false); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-primary/10">
            <Lock className="h-6 w-6 text-primary" />
          </div>
          <DialogTitle className="text-center">
            {tableNumber ? `Table ${tableNumber} PIN` : "Table PIN"}
          </DialogTitle>
          <DialogDescription className="text-center">
            {sessionActive
              ? "To keep orders safe, enter the 4-digit PIN that staff gave you for this table."
              : "This table hasn't been activated yet. Please ask staff to activate your table. They'll give you a 4-digit PIN."}
          </DialogDescription>
        </DialogHeader>

        {sessionActive ? (
          <div className="flex flex-col items-center gap-4 py-2">
            <InputOTP
              maxLength={4}
              value={pin}
              onChange={(v) => { setPin(v.replace(/\D/g, "")); setError(null); }}
              onComplete={(v: string) => verify(v)}
              inputMode="numeric"
              pattern="^[0-9]*$"
              autoFocus
              disabled={verifying}
            >
              <InputOTPGroup>
                <InputOTPSlot index={0} className="h-14 w-12 text-2xl" />
                <InputOTPSlot index={1} className="h-14 w-12 text-2xl" />
                <InputOTPSlot index={2} className="h-14 w-12 text-2xl" />
                <InputOTPSlot index={3} className="h-14 w-12 text-2xl" />
              </InputOTPGroup>
            </InputOTP>
            {error && <p className="text-sm text-destructive text-center" role="alert">{error}</p>}
            <Button className="w-full" onClick={() => verify(pin)} disabled={verifying || pin.length !== 4}>
              {verifying ? <Loader2 className="h-4 w-4 animate-spin" /> : "Verify & continue"}
            </Button>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-3 py-2">
            {error && <p className="text-sm text-destructive text-center" role="alert">{error}</p>}
            <Button variant="outline" className="w-full" onClick={recheck} disabled={rechecking}>
              {rechecking ? <Loader2 className="h-4 w-4 animate-spin" /> : <><RefreshCw className="mr-2 h-4 w-4" /> Staff activated it — check again</>}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
