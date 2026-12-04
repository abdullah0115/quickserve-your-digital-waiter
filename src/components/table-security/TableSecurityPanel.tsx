import { useCallback, useEffect, useMemo, useState } from "react";
import { format, formatDistanceToNowStrict } from "date-fns";
import { KeyRound, Loader2, Lock, LockOpen, QrCode as QrIcon, RefreshCw, ShieldCheck, TriangleAlert, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";

interface Business { id: string; name: string; slug: string; }
interface TableQr { id: string; table_number: string; label: string; }
interface Session {
  id: string; qr_code_id: string; pin: string; status: string;
  failed_attempts: number; activated_at: string; expires_at: string;
}

// Must match the cap inside verify_table_pin
// (supabase/migrations/20261205000000_smart_table_security.sql).
const MAX_FAILED_ATTEMPTS = 10;
const REFRESH_MS = 20_000;

function byTableNumber(a: TableQr, b: TableQr) {
  const na = Number(a.table_number), nb = Number(b.table_number);
  if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
  return a.table_number.localeCompare(b.table_number);
}

// Smart Table Security, staff side. Staff activate a table when a party
// sits down. That issues a 4-digit PIN to read out to the customers, and
// only phones that entered it can order for that table. All rules are
// enforced in Postgres; this panel only calls activate/close and displays
// state (RLS limits it to this business; the access token column is
// never readable from the client).
export function TableSecurityPanel({ business }: { business: Business }) {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [savingToggle, setSavingToggle] = useState(false);
  const [tables, setTables] = useState<TableQr[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyQr, setBusyQr] = useState<string | null>(null);
  const [, setTick] = useState(0);

  const load = useCallback(async () => {
    const [bizRes, qrRes, sessRes] = await Promise.all([
      supabase.from("businesses").select("table_pin_required").eq("id", business.id).single(),
      supabase.from("qr_codes").select("id,table_number,label").eq("business_id", business.id).eq("is_active", true),
      supabase.from("table_sessions")
        .select("id,qr_code_id,pin,status,failed_attempts,activated_at,expires_at")
        .eq("business_id", business.id)
        .eq("status", "active"),
    ]);
    const firstError = bizRes.error ?? qrRes.error ?? sessRes.error;
    if (firstError) toast.error(firstError.message);
    if (bizRes.data) setEnabled(bizRes.data.table_pin_required);
    if (qrRes.data) setTables([...qrRes.data].sort(byTableNumber));
    if (sessRes.data) setSessions(sessRes.data);
    setLoading(false);
  }, [business.id]);

  useEffect(() => {
    load();
    // Keeps PINs, expiries and wrong-attempt counts current across staff
    // devices, and re-renders the "expires in" countdowns.
    const interval = setInterval(() => { load(); setTick((t) => t + 1); }, REFRESH_MS);
    const onFocus = () => load();
    window.addEventListener("focus", onFocus);
    return () => { clearInterval(interval); window.removeEventListener("focus", onFocus); };
  }, [load]);

  const sessionByQr = useMemo(() => {
    const now = Date.now();
    const map = new Map<string, Session>();
    for (const s of sessions) {
      if (new Date(s.expires_at).getTime() > now) map.set(s.qr_code_id, s);
    }
    return map;
  }, [sessions]);

  const toggle = async (next: boolean) => {
    setSavingToggle(true);
    const { error } = await supabase.from("businesses").update({ table_pin_required: next }).eq("id", business.id);
    setSavingToggle(false);
    if (error) return toast.error(error.message);
    setEnabled(next);
    toast.success(next
      ? "Table PIN is ON. Customers now need a PIN from staff to order."
      : "Table PIN is OFF. Customers can order with just the QR code.");
  };

  const activate = async (q: TableQr, isRenew: boolean) => {
    if (isRenew && !confirm(`Issue a new PIN for ${q.label}? Phones that used the old PIN will need the new one to order.`)) return;
    setBusyQr(q.id);
    const { data, error } = await supabase.rpc("activate_table_session", { p_qr_code_id: q.id }).single();
    setBusyQr(null);
    if (error) return toast.error(error.message);
    toast.success(`${q.label} is active. PIN: ${data.pin}`);
    load();
  };

  const close = async (q: TableQr) => {
    if (!confirm(`Close ${q.label}? Customers at this table won't be able to order until you activate it again.`)) return;
    setBusyQr(q.id);
    const { error } = await supabase.rpc("close_table_session", { p_qr_code_id: q.id });
    setBusyQr(null);
    if (error) return toast.error(error.message);
    toast.success(`${q.label} closed.`);
    load();
  };

  const activeCount = sessionByQr.size;

  return (
    <div>
      <div className="mb-6">
        <h1 className="font-display text-3xl font-bold">Table Security</h1>
        <p className="text-muted-foreground mt-1">
          Stop fake orders from people who only have a photo of your QR code.
        </p>
      </div>

      <Card className="mb-6"><CardContent className="p-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="font-semibold flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-secondary" /> Require a table PIN to order
            </div>
            <p className="text-sm text-muted-foreground mt-1 max-w-xl">
              When on, customers can still browse the menu, but they can only order after staff activate their
              table and give them its 4-digit PIN. Takeaway orders that don't come from a table QR are not affected.
            </p>
          </div>
          {enabled === null ? (
            <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
          ) : (
            <Switch checked={enabled} disabled={savingToggle} onCheckedChange={toggle} aria-label="Require table PIN" />
          )}
        </div>
      </CardContent></Card>

      <Card className="mb-6 border-accent/40 bg-accent/5"><CardContent className="p-5 text-sm">
        <div className="font-semibold mb-2">How it works</div>
        <ol className="space-y-1.5 text-muted-foreground list-decimal list-inside">
          <li>A party sits down → tap <span className="text-foreground font-medium">Activate</span> on their table below.</li>
          <li>Tell them the 4-digit PIN shown on the card. They enter it once after scanning the QR.</li>
          <li>When they leave, tap <span className="text-foreground font-medium">Close</span>. The PIN stops working immediately. (Tables close by themselves after 4 hours.)</li>
        </ol>
        <p className="text-muted-foreground mt-3">
          After {MAX_FAILED_ATTEMPTS} wrong PIN guesses a table stops accepting new PINs until you tap <span className="text-foreground font-medium">New PIN</span>. Phones that already verified keep working.
        </p>
      </CardContent></Card>

      {enabled === false && activeCount === 0 && !loading && (
        <div className="mb-6 flex items-center gap-3 rounded-xl border p-4 text-sm text-muted-foreground">
          <LockOpen className="w-5 h-5 shrink-0" />
          Table PIN is off, so tables don't need to be activated. Turn it on above to start using it.
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-20"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
      ) : tables.length === 0 ? (
        <Card className="border-dashed"><CardContent className="p-12 text-center">
          <QrIcon className="w-10 h-10 mx-auto mb-3 text-muted-foreground" />
          <p className="text-muted-foreground">No tables yet. Create table QR codes in the QR Codes tab first.</p>
        </CardContent></Card>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {tables.map((q) => {
            const s = sessionByQr.get(q.id);
            const locked = !!s && s.failed_attempts >= MAX_FAILED_ATTEMPTS;
            const busy = busyQr === q.id;
            return (
              <Card key={q.id} className={cn(s && !locked && "border-status-ready", locked && "border-destructive")}>
                <CardContent className="p-5">
                  <div className="flex items-center justify-between mb-3">
                    <div className="font-semibold">{q.label}</div>
                    {!s ? (
                      <Badge variant="secondary" className="gap-1"><Lock className="w-3 h-3" /> Inactive</Badge>
                    ) : locked ? (
                      <Badge variant="destructive" className="gap-1"><TriangleAlert className="w-3 h-3" /> Locked</Badge>
                    ) : (
                      <Badge className="gap-1 bg-status-ready text-white hover:bg-status-ready"><LockOpen className="w-3 h-3" /> Active</Badge>
                    )}
                  </div>

                  {s ? (
                    <>
                      <div className="text-xs text-muted-foreground mb-1">Table PIN</div>
                      <div className="flex gap-2 mb-3" aria-label={`PIN ${s.pin.split("").join(" ")}`}>
                        {s.pin.split("").map((d, i) => (
                          <span key={i} className="w-11 h-12 rounded-lg border-2 bg-muted/40 flex items-center justify-center font-mono text-2xl font-bold">
                            {d}
                          </span>
                        ))}
                      </div>
                      <div className="text-xs text-muted-foreground space-y-0.5 mb-4">
                        <div>Activated {format(new Date(s.activated_at), "h:mm a")} · closes {formatDistanceToNowStrict(new Date(s.expires_at), { addSuffix: true })}</div>
                        {s.failed_attempts > 0 && (
                          <div className={cn(locked ? "text-destructive font-medium" : "text-accent")}>
                            {locked
                              ? `${s.failed_attempts} wrong PIN attempts: new phones are blocked. Tap New PIN.`
                              : `${s.failed_attempts} wrong PIN attempt${s.failed_attempts === 1 ? "" : "s"}`}
                          </div>
                        )}
                      </div>
                      <div className="flex gap-2">
                        <Button size="sm" variant={locked ? "default" : "outline"} className="flex-1" disabled={busy} onClick={() => activate(q, true)}>
                          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <><RefreshCw className="w-4 h-4 mr-1" /> New PIN</>}
                        </Button>
                        <Button size="sm" variant="outline" className="flex-1" disabled={busy} onClick={() => close(q)}>
                          <XCircle className="w-4 h-4 mr-1" /> Close
                        </Button>
                      </div>
                    </>
                  ) : (
                    <>
                      <p className="text-xs text-muted-foreground mb-4">
                        {enabled ? "Customers at this table can't order until you activate it." : "Activate to issue a PIN for this table."}
                      </p>
                      <Button size="sm" className="w-full bg-primary text-primary-foreground" disabled={busy} onClick={() => activate(q, false)}>
                        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <><KeyRound className="w-4 h-4 mr-1" /> Activate table</>}
                      </Button>
                    </>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
