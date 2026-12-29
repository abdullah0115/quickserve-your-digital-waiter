import { useEffect, useState, useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import {
  Coffee, LayoutDashboard, UtensilsCrossed, ClipboardList, QrCode as QrIcon,
  BarChart3, Settings, LogOut, Plus, Loader2, ChefHat, Bell, CheckCircle, Clock,
  Trash2, ExternalLink, Eye, Monitor, TrendingUp, TrendingDown, ShieldCheck, Printer, ScanLine, TriangleAlert, RefreshCw,
  Download, ReceiptText, Wallet, Sparkles,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { QrPrintDialog } from "@/components/qr-print/QrPrintDialog";
import { ScanMenuDialog } from "@/components/menu-scanner/ScanMenuDialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import type { DateRange } from "react-day-picker";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "sonner";
import { SEO } from "@/components/SEO";
import { NotificationBell } from "@/components/NotificationBell";
import { cn } from "@/lib/utils";
import { getAppOrigin, whatsappLink } from "@/lib/site";
import { format, startOfDay } from "date-fns";
import { businessSettingsSchema, menuItemFormSchema, qrCodeFormSchema, firstZodError } from "@/lib/validation";
import { useSubscriptionLimits, type PlanLimits, type SubscriptionUsage } from "@/hooks/useSubscriptionLimits";
import { ImageUploadField } from "@/components/ImageUploadField";
import { deleteMenuImage } from "@/lib/uploadMenuImage";
import { ThemePresetPicker } from "@/components/menu/ThemePresetPicker";
import { DealsManager } from "@/components/menu/DealsManager";
import type { ThemePresetKey } from "@/lib/theme";
import { OrderBillDialog } from "@/components/billing/OrderBillDialog";
import { PaymentActions, PaymentBadge } from "@/components/billing/PaymentActions";
import { PaymentSettingsCard } from "@/components/billing/PaymentSettingsCard";
import { AiAgent } from "@/components/agent/AiAgent";
import type { PaymentMethod, PaymentStatus } from "@/lib/payments";
import { getAutoPrintOnPaid, setAutoPrintOnPaid } from "@/lib/billPrint";

interface Business { id: string; name: string; slug: string; }
interface Category { id: string; name: string; display_order: number; }
interface MenuItem {
  id: string; name: string; description: string | null; price: number;
  category_id: string | null; is_available: boolean; is_featured: boolean; image_url: string | null;
  is_deal?: boolean; deal_items?: unknown;
}
interface Order {
  id: string; business_id: string; token_number: number; customer_name: string;
  order_items: Array<{ name: string; quantity: number; price: number; added_by_name: string; created_at: string }>;
  total_amount: number; status: "pending" | "preparing" | "ready" | "completed" | "cancelled";
  table_number: string | null; order_type: string; notes: string | null; created_at: string;
  payment_status: PaymentStatus; payment_method: PaymentMethod | null; bill_requested_at: string | null;
  payment_claimed_at: string | null; payment_proof_id: string | null;
}
interface QrCode { id: string; table_number: string; label: string; is_active: boolean; }

const NAV = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "orders", label: "Live Orders", icon: ClipboardList },
  { id: "billing", label: "Billing", icon: ReceiptText },
  { id: "menu", label: "Menu", icon: UtensilsCrossed },
  { id: "qr", label: "QR Codes", icon: QrIcon },
  { id: "analytics", label: "Analytics", icon: BarChart3 },
  { id: "agent", label: "AI Agent", icon: Sparkles },
  { id: "settings", label: "Settings", icon: Settings },
];

export default function Dashboard() {
  const { user, isAdmin, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const [business, setBusiness] = useState<Business | null>(null);
  const [tab, setTab] = useState("overview");
  const [loading, setLoading] = useState(true);
  const [liveCount, setLiveCount] = useState(0);
  const { limits, usage: planUsage } = useSubscriptionLimits(business?.id);

  useEffect(() => {
    if (authLoading) return;
    if (!user) { navigate("/auth"); return; }
    supabase.from("businesses").select("id,name,slug").eq("owner_id", user.id).limit(1).maybeSingle()
      .then(
        ({ data, error }) => {
          if (error) { toast.error(error.message); setLoading(false); return; }
          if (!data) navigate("/onboarding");
          else setBusiness(data as Business);
          setLoading(false);
        },
        (err) => {
          toast.error(err instanceof Error ? err.message : "Failed to load dashboard");
          setLoading(false);
        }
      );
  }, [user, authLoading, navigate]);

  // Live-order count for the sidebar badge — independent of whichever tab is
  // active, so it stays accurate even while looking at Menu/Analytics/etc.
  useEffect(() => {
    if (!business?.id) return;
    const bizId = business.id;
    const loadCount = async () => {
      const { count } = await supabase.from("orders")
        .select("id", { count: "exact", head: true })
        .eq("business_id", bizId)
        .in("status", ["pending", "preparing", "ready"]);
      setLiveCount(count ?? 0);
    };
    loadCount();
    const ch = supabase.channel(`live-count-${bizId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "orders", filter: `business_id=eq.${bizId}` }, loadCount)
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [business?.id]);

  const handleLogout = async () => {
    await supabase.auth.signOut();
    navigate("/");
  };

  if (loading || !business) {
    return <div className="min-h-screen flex items-center justify-center"><Loader2 className="w-6 h-6 animate-spin" /></div>;
  }

  return (
    <>
      <SEO title={`Dashboard | ${business.name}`} description="Manage your business" noIndex />
      <div className="min-h-screen bg-muted/30 flex">
        {/* Sidebar */}
        <aside className="hidden lg:flex w-64 bg-card border-r flex-col">
          <div className="p-6 border-b">
            <div className="flex items-center gap-2 mb-1">
              <div className="w-8 h-8 rounded-lg bg-gradient-coffee flex items-center justify-center">
                <Coffee className="w-4 h-4 text-accent" />
              </div>
              <span className="font-display font-bold">QuickWaiterz</span>
            </div>
            <div className="text-xs text-muted-foreground mt-2 truncate">{business.name}</div>
          </div>
          <nav className="flex-1 p-3 space-y-1">
            {NAV.map((n) => (
              <button
                key={n.id}
                onClick={() => setTab(n.id)}
                className={cn(
                  "w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition",
                  tab === n.id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground"
                )}
              >
                <n.icon className="w-4 h-4" /> {n.label}
                {n.id === "orders" && liveCount > 0 && (
                  <Badge className="ml-auto bg-accent text-accent-foreground h-5 min-w-5 px-1.5 flex items-center justify-center text-xs">
                    {liveCount}
                  </Badge>
                )}
              </button>
            ))}
          </nav>
          <div className="p-3 border-t space-y-1">
            {isAdmin && (
              <a href="/admin" className="flex items-center gap-3 px-3 py-2 rounded-lg text-sm text-muted-foreground hover:bg-muted">
                <ShieldCheck className="w-4 h-4" /> Admin
              </a>
            )}
            <a href={`/${business.slug}`} target="_blank" rel="noreferrer" className="flex items-center gap-3 px-3 py-2 rounded-lg text-sm text-muted-foreground hover:bg-muted">
              <ExternalLink className="w-4 h-4" /> View public page
            </a>
            <button onClick={handleLogout} className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm text-muted-foreground hover:bg-muted">
              <LogOut className="w-4 h-4" /> Sign out
            </button>
          </div>
        </aside>

        {/* Main */}
        <main className="flex-1 overflow-auto">
          {/* Top bar — tab select only shows on mobile (sidebar covers it on
              desktop), but this single bar (and the one NotificationBell
              inside it) is always mounted, so the bell never double-mounts
              and its realtime subscription never collides with itself. */}
          <div className="bg-card border-b p-3 sticky top-0 z-10 flex items-center gap-2">
            <div className="flex-1 min-w-0 lg:hidden">
              <Select value={tab} onValueChange={setTab}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {NAV.map((n) => (
                    <SelectItem key={n.id} value={n.id}>
                      {n.label}{n.id === "orders" && liveCount > 0 ? ` (${liveCount})` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex-1 hidden lg:block" />
            <NotificationBell />
          </div>

          <div className="p-6 lg:p-10 max-w-7xl mx-auto">
            {limits?.isPending ? (
              <div className="mb-6 flex flex-col sm:flex-row sm:items-center gap-3 rounded-2xl border border-accent/40 bg-accent/10 p-4">
                <Clock className="hidden sm:block w-5 h-5 text-accent shrink-0" />
                <div className="flex-1">
                  <div className="font-semibold">Your account is awaiting activation</div>
                  <p className="text-sm text-muted-foreground mt-0.5">
                    Go ahead and set up your menu and tables. Customers can start ordering as soon as our team activates your account.
                  </p>
                </div>
                <a href={whatsappLink(`Hi! Please activate my QuickWaiterz account: ${business.name} (/${business.slug})`)} target="_blank" rel="noreferrer">
                  <Button size="sm" className="w-full sm:w-auto bg-primary hover:bg-primary-hover text-primary-foreground shrink-0">
                    Message us on WhatsApp
                  </Button>
                </a>
              </div>
            ) : limits?.isLocked && (
              <div className="mb-6 flex items-start gap-3 rounded-xl border border-destructive/40 bg-destructive/10 p-4">
                <TriangleAlert className="w-5 h-5 text-destructive shrink-0 mt-0.5" />
                <div className="flex-1">
                  <div className="font-semibold text-destructive">Online ordering is paused</div>
                  <p className="text-sm text-muted-foreground mt-0.5">
                    Your dashboard and past orders are still here, but customers can't place new online orders right now. Contact us to reactivate.
                  </p>
                </div>
                <a href={whatsappLink(`Hi! Please reactivate my QuickWaiterz account: ${business.name} (/${business.slug})`)} target="_blank" rel="noreferrer">
                  <Button size="sm" className="bg-primary hover:bg-primary-hover text-primary-foreground shrink-0">
                    Contact us
                  </Button>
                </a>
              </div>
            )}
            {tab === "overview" && <Overview business={business} />}
            {tab === "orders" && <OrdersKDS business={business} />}
            {tab === "billing" && <BillingPanel business={business} />}
            {tab === "menu" && <MenuManager business={business} />}
            {tab === "qr" && <QrManager business={business} limits={limits} usage={planUsage} />}
            {tab === "analytics" && <Analytics business={business} limits={limits} />}
            {tab === "agent" && <AiAgent business={business} />}
            {tab === "settings" && <SettingsPanel business={business} onUpdate={setBusiness} />}
          </div>
        </main>
      </div>
    </>
  );
}

function Overview({ business }: { business: Business }) {
  const [stats, setStats] = useState({ todayOrders: 0, todayRevenue: 0, pending: 0, items: 0 });
  useEffect(() => {
    (async () => {
      const today = new Date(); today.setHours(0,0,0,0);
      const { data: orders } = await supabase.from("orders").select("total_amount,status")
        .eq("business_id", business.id).gte("created_at", today.toISOString());
      const { count: itemCount } = await supabase.from("menu_items").select("*", { count: "exact", head: true })
        .eq("business_id", business.id);
      setStats({
        todayOrders: orders?.length ?? 0,
        todayRevenue: orders?.reduce((s, o) => s + Number(o.total_amount), 0) ?? 0,
        pending: orders?.filter((o) => o.status === "pending" || o.status === "preparing").length ?? 0,
        items: itemCount ?? 0,
      });
    })();
  }, [business.id]);

  const cards = [
    { label: "Today's Orders", value: stats.todayOrders, icon: ClipboardList, color: "bg-secondary/10 text-secondary" },
    { label: "Today's Revenue", value: `PKR ${stats.todayRevenue.toLocaleString()}`, icon: TrendingUp, color: "bg-accent/15 text-accent" },
    { label: "Active Orders", value: stats.pending, icon: ChefHat, color: "bg-status-preparing/15 text-status-preparing" },
    { label: "Menu Items", value: stats.items, icon: UtensilsCrossed, color: "bg-primary/10 text-primary" },
  ];
  return (
    <div>
      <div className="mb-8">
        <h1 className="font-display text-3xl font-bold">Welcome back 👋</h1>
        <p className="text-muted-foreground mt-1">Here's how {business.name} is doing today.</p>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        {cards.map((c) => (
          <Card key={c.label} className="border-border/60">
            <CardContent className="p-5">
              <div className={cn("w-10 h-10 rounded-xl flex items-center justify-center mb-3", c.color)}>
                <c.icon className="w-5 h-5" />
              </div>
              <div className="font-mono text-2xl font-bold">{c.value}</div>
              <div className="text-xs text-muted-foreground mt-0.5">{c.label}</div>
            </CardContent>
          </Card>
        ))}
      </div>
      <Card>
        <CardContent className="p-6">
          <h3 className="font-display text-lg font-semibold mb-4">Quick links</h3>
          <div className="grid sm:grid-cols-3 gap-3">
            <a href={`/${business.slug}`} target="_blank" rel="noreferrer" className="p-4 rounded-xl border hover:border-accent hover:shadow-soft transition">
              <Eye className="w-5 h-5 text-accent mb-2" />
              <div className="font-semibold text-sm">View landing page</div>
              <div className="text-xs text-muted-foreground">/{business.slug}</div>
            </a>
            <a href={`/${business.slug}/menu`} target="_blank" rel="noreferrer" className="p-4 rounded-xl border hover:border-accent hover:shadow-soft transition">
              <UtensilsCrossed className="w-5 h-5 text-secondary mb-2" />
              <div className="font-semibold text-sm">Open menu</div>
              <div className="text-xs text-muted-foreground">Customer view</div>
            </a>
            <a href={`/${business.slug}/display`} target="_blank" rel="noreferrer" className="p-4 rounded-xl border hover:border-accent hover:shadow-soft transition">
              <Monitor className="w-5 h-5 text-primary mb-2" />
              <div className="font-semibold text-sm">Display screen</div>
              <div className="text-xs text-muted-foreground">For wall monitors</div>
            </a>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function OrdersKDS({ business }: { business: Business }) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    // Active kitchen orders, plus today's served-but-unpaid ones (the
    // "To collect" column) — a dine-in table usually pays after eating.
    const todayStart = startOfDay(new Date()).toISOString();
    const { data, error } = await supabase.from("orders").select("*, order_items(*)")
      .eq("business_id", business.id)
      .or(`status.in.(pending,preparing,ready),and(status.eq.completed,payment_status.neq.paid,created_at.gte.${todayStart})`)
      .order("created_at", { ascending: true });
    if (error) toast.error(error.message);
    else {
      const withSortedItems = (data as unknown as Order[]).map((o) => ({
        ...o,
        order_items: [...o.order_items].sort((a, b) => a.created_at.localeCompare(b.created_at)),
      }));
      setOrders(withSortedItems);
    }
    setLoading(false);
  }, [business.id]);

  useEffect(() => {
    load();
    const ch = supabase.channel(`kds-${business.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "orders", filter: `business_id=eq.${business.id}` }, load)
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [business.id, load]);

  const updateStatus = async (id: string, status: Order["status"]) => {
    const completedAt = status === "completed" ? new Date().toISOString() : undefined;
    const { error } = await supabase.from("orders").update({ status, ...(completedAt ? { completed_at: completedAt } : {}) }).eq("id", id);
    if (error) { toast.error(error.message); return; }
    toast.success(`Order marked as ${status}`);
    // Update the board immediately instead of waiting on the realtime
    // round-trip — that channel is still there to pick up changes made by
    // other staff/devices, but our own click shouldn't need to wait for it.
    setOrders((prev) => prev.map((o) => (o.id === id ? { ...o, status, ...(completedAt ? { completed_at: completedAt } : {}) } : o)));
  };

  const patchOrder = (id: string, patch: Partial<Order>) =>
    setOrders((prev) => prev
      .map((o) => (o.id === id ? { ...o, ...patch } : o))
      // A paid, completed order has nothing left to do on this board.
      .filter((o) => !(o.status === "completed" && o.payment_status === "paid")));

  const cols = [
    { status: "pending" as const, title: "New", icon: Clock, color: "border-status-pending bg-status-pending/5" },
    { status: "preparing" as const, title: "Preparing", icon: ChefHat, color: "border-status-preparing bg-status-preparing/5" },
    { status: "ready" as const, title: "Ready", icon: Bell, color: "border-status-ready bg-status-ready/5" },
    { status: "completed" as const, title: "To collect", icon: Wallet, color: "border-accent bg-accent/5" },
  ];

  return (
    <div>
      <div className="mb-6">
        <h1 className="font-display text-3xl font-bold">Live Orders</h1>
        <p className="text-muted-foreground mt-1">Real-time kitchen display. Served orders wait in "To collect" until they're paid.</p>
      </div>
      {loading ? (
        <div className="flex items-center justify-center py-20"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
      ) : (
      <div className="grid md:grid-cols-2 xl:grid-cols-4 gap-4">
        {cols.map((col) => {
          const list = orders.filter((o) => o.status === col.status);
          return (
            <div key={col.status} className={cn("rounded-2xl border-2 p-4", col.color)}>
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <col.icon className="w-5 h-5" />
                  <h2 className="font-display font-bold text-lg">{col.title}</h2>
                </div>
                <Badge variant="secondary">{list.length}</Badge>
              </div>
              <div className="space-y-3">
                <AnimatePresence>
                  {list.map((o) => (
                    <motion.div key={o.id} layout initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.9 }}>
                      <Card className="border bg-card">
                        <CardContent className="p-4">
                          <div className="flex items-center justify-between mb-2">
                            <span className="font-mono text-2xl font-bold">#{o.token_number}</span>
                            <span className="text-xs text-muted-foreground">{format(new Date(o.created_at), "h:mm a")}</span>
                          </div>
                          <PaymentBadge order={o} className="mb-2" />
                          <div className="text-sm font-medium mb-1">{o.customer_name}</div>
                          {o.table_number && <div className="text-xs text-muted-foreground mb-2">Table {o.table_number}</div>}
                          <div className="text-xs text-muted-foreground space-y-0.5 mb-3 border-t pt-2">
                            {o.order_items.map((it, i) => (
                              <div key={i}>
                                {it.quantity}× {it.name}
                                {it.added_by_name && it.added_by_name !== o.customer_name && (
                                  <span className="text-muted-foreground/60"> ({it.added_by_name})</span>
                                )}
                              </div>
                            ))}
                          </div>
                          <div className="text-sm font-semibold mb-3">PKR {Number(o.total_amount).toLocaleString()}</div>
                          {col.status === "pending" && (
                            <Button size="sm" className="w-full bg-status-preparing hover:opacity-90 text-white" onClick={() => updateStatus(o.id, "preparing")}>
                              Start Preparing
                            </Button>
                          )}
                          {col.status === "preparing" && (
                            <Button size="sm" className="w-full bg-status-ready hover:opacity-90 text-white" onClick={() => updateStatus(o.id, "ready")}>
                              <CheckCircle className="w-4 h-4 mr-1" /> Mark Ready
                            </Button>
                          )}
                          {col.status === "ready" && (
                            <Button size="sm" className="w-full bg-primary text-primary-foreground" onClick={() => updateStatus(o.id, "completed")}>
                              {o.payment_status === "paid" ? "Complete" : "Served · collect later"}
                            </Button>
                          )}
                          <PaymentActions
                            order={o}
                            business={business}
                            className="mt-2"
                            onChanged={(patch) => patchOrder(o.id, patch as Partial<Order>)}
                          />
                        </CardContent>
                      </Card>
                    </motion.div>
                  ))}
                </AnimatePresence>
                {list.length === 0 && <div className="text-center text-sm text-muted-foreground py-8">No orders</div>}
              </div>
            </div>
          );
        })}
      </div>
      )}
    </div>
  );
}

function BillingPanel({ business }: { business: Business }) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [billOrder, setBillOrder] = useState<Order | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("orders").select("*, order_items(*)")
      .eq("business_id", business.id)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) toast.error(error.message);
    else setOrders((data as unknown as Order[]).map((order) => ({
      ...order,
      order_items: [...order.order_items].sort((a, b) => a.created_at.localeCompare(b.created_at)),
    })));
    setLoading(false);
  }, [business.id]);

  useEffect(() => {
    load();
    const channel = supabase.channel(`billing-${business.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "orders", filter: `business_id=eq.${business.id}` }, load)
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [business.id, load]);

  const [filter, setFilter] = useState<"all" | "unpaid">("all");
  const [autoPrint, setAutoPrint] = useState(getAutoPrintOnPaid);
  const patchOrder = (id: string, patch: Partial<Order>) => {
    setOrders((prev) => prev.map((o) => (o.id === id ? { ...o, ...patch } : o)));
    setBillOrder((prev) => (prev && prev.id === id ? { ...prev, ...patch } : prev));
  };
  const visible = filter === "unpaid"
    ? orders.filter((o) => o.status !== "cancelled" && o.payment_status !== "paid")
    : orders;

  return <div>
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="font-display text-3xl font-bold">Billing</h1>
        <p className="text-muted-foreground mt-1">Every order automatically has a bill. Customers see it on their phone and can pay to your accounts (Settings → Payments).</p>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <Switch checked={autoPrint} onCheckedChange={(on) => { setAutoPrint(on); setAutoPrintOnPaid(on); }} />
        Print bill automatically when marked paid <span className="text-muted-foreground">(this device)</span>
      </label>
    </div>
    <Tabs value={filter} onValueChange={(v) => setFilter(v as "all" | "unpaid")} className="mb-4">
      <TabsList>
        <TabsTrigger value="all">All</TabsTrigger>
        <TabsTrigger value="unpaid">Unpaid</TabsTrigger>
      </TabsList>
    </Tabs>
    {loading ? <div className="flex justify-center py-20"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div> :
      <Card><CardContent className="p-0 divide-y">
        {visible.map((order) => <div key={order.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div>
            <div className="font-semibold">Order #{order.token_number} <span className="text-sm font-normal text-muted-foreground">· {order.customer_name}</span></div>
            <div className="text-xs text-muted-foreground mt-1">{order.table_number ? `Table ${order.table_number}` : "Takeaway"} · {format(new Date(order.created_at), "MMM d, h:mm a")} · {order.status}</div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {order.status !== "cancelled" && <PaymentBadge order={order} />}
            <span className="font-mono font-semibold">PKR {Number(order.total_amount).toLocaleString()}</span>
            <Button size="sm" variant="outline" onClick={() => setBillOrder(order)}><ReceiptText className="w-4 h-4 mr-1" /> Bill</Button>
          </div>
        </div>)}
        {visible.length === 0 && <div className="p-12 text-center text-muted-foreground">{filter === "unpaid" ? "Nothing left to collect." : "Bills will appear automatically when customers place orders."}</div>}
      </CardContent></Card>}
    <OrderBillDialog
      open={!!billOrder}
      onOpenChange={(open) => { if (!open) setBillOrder(null); }}
      order={billOrder}
      business={business}
      onPaymentChanged={(patch) => billOrder && patchOrder(billOrder.id, patch as Partial<Order>)}
    />
  </div>;
}

function MenuManager({ business }: { business: Business }) {
  const [categories, setCategories] = useState<Category[]>([]);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [showItem, setShowItem] = useState(false);
  const [editing, setEditing] = useState<MenuItem | null>(null);
  const [form, setForm] = useState({ name: "", description: "", price: "", category_id: "", is_featured: false, image_url: "" });
  const [newCat, setNewCat] = useState("");
  const [showScan, setShowScan] = useState(false);

  const load = useCallback(async () => {
    const [c, i] = await Promise.all([
      supabase.from("menu_categories").select("*").eq("business_id", business.id).order("display_order"),
      supabase.from("menu_items").select("*").eq("business_id", business.id).order("created_at", { ascending: false }),
    ]);
    if (c.data) setCategories(c.data as Category[]);
    if (i.data) setItems(i.data as unknown as MenuItem[]);
  }, [business.id]);
  useEffect(() => { load(); }, [load]);

  const openNew = () => {
    setEditing(null);
    setForm({ name: "", description: "", price: "", category_id: categories[0]?.id ?? "", is_featured: false, image_url: "" });
    setShowItem(true);
  };
  const openEdit = (it: MenuItem) => {
    setEditing(it);
    setForm({
      name: it.name, description: it.description ?? "", price: String(it.price),
      category_id: it.category_id ?? "", is_featured: it.is_featured, image_url: it.image_url ?? "",
    });
    setShowItem(true);
  };

  const saveItem = async () => {
    const parsed = menuItemFormSchema.safeParse(form);
    if (!parsed.success) return toast.error(firstZodError(parsed));
    const payload = {
      business_id: business.id, name: form.name, description: form.description || null,
      price: Number(form.price), category_id: form.category_id || null,
      is_featured: form.is_featured, image_url: form.image_url || null,
    };
    const { error } = editing
      ? await supabase.from("menu_items").update(payload).eq("id", editing.id)
      : await supabase.from("menu_items").insert(payload);
    if (error) toast.error(error.message);
    else { toast.success(editing ? "Updated" : "Added"); setShowItem(false); load(); }
  };

  const deleteItem = async (id: string, imageUrl: string | null) => {
    if (!confirm("Delete this item?")) return;
    const { error } = await supabase.from("menu_items").delete().eq("id", id);
    if (error) toast.error(error.message);
    else { toast.success("Deleted"); deleteMenuImage(imageUrl); load(); }
  };

  const toggleAvail = async (it: MenuItem) => {
    await supabase.from("menu_items").update({ is_available: !it.is_available }).eq("id", it.id);
    load();
  };

  const addCategory = async () => {
    if (!newCat) return;
    const { error } = await supabase.from("menu_categories").insert({
      business_id: business.id, name: newCat, display_order: categories.length,
    });
    if (error) toast.error(error.message); else { setNewCat(""); load(); toast.success("Category added"); }
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-6 flex-wrap gap-3">
        <div>
          <h1 className="font-display text-3xl font-bold">Menu</h1>
          <p className="text-muted-foreground mt-1">{items.filter(item => !item.is_deal).length} items · {items.filter(item => item.is_deal).length} deals · {categories.length} categories</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setShowScan(true)}><ScanLine className="w-4 h-4 mr-1" /> Scan Menu</Button>
          <Button onClick={openNew} className="bg-primary text-primary-foreground"><Plus className="w-4 h-4 mr-1" /> Add Item</Button>
        </div>
      </div>

      <ScanMenuDialog
        open={showScan}
        onOpenChange={setShowScan}
        businessId={business.id}
        categories={categories}
        categoryCount={categories.length}
        onImported={load}
        onManualFallback={openNew}
      />

      <Tabs defaultValue="items">
        <TabsList>
          <TabsTrigger value="items">Items</TabsTrigger>
          <TabsTrigger value="cats">Categories</TabsTrigger>
          <TabsTrigger value="deals">Deals</TabsTrigger>
        </TabsList>
        <TabsContent value="items" className="mt-6">
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
            {items.filter(item => !item.is_deal).map((it) => (
              <Card key={it.id} className={cn("overflow-hidden", !it.is_available && "opacity-60")}>
                {it.image_url ? (
                  <img src={it.image_url} alt="" className="w-full aspect-4/3 object-cover" />
                ) : (
                  <div className="w-full aspect-4/3 bg-muted flex items-center justify-center">
                    <UtensilsCrossed className="w-8 h-8 text-muted-foreground/50" />
                  </div>
                )}
                <CardContent className="p-5">
                  <div className="flex items-start justify-between mb-2">
                    <h3 className="font-semibold">{it.name}</h3>
                    {it.is_featured && <Badge className="bg-accent text-accent-foreground text-xs">★</Badge>}
                  </div>
                  {it.description && <p className="text-xs text-muted-foreground mb-3 line-clamp-2">{it.description}</p>}
                  <div className="font-mono font-bold text-lg mb-3">PKR {Number(it.price).toLocaleString()}</div>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Switch checked={it.is_available} onCheckedChange={() => toggleAvail(it)} />
                      <span className="text-xs text-muted-foreground">{it.is_available ? "Available" : "Hidden"}</span>
                    </div>
                    <div className="flex gap-1">
                      <Button size="sm" variant="ghost" onClick={() => openEdit(it)}>Edit</Button>
                      <Button size="sm" variant="ghost" onClick={() => deleteItem(it.id, it.image_url)}><Trash2 className="w-4 h-4 text-destructive" /></Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
            {items.every(item => item.is_deal) && (
              <Card className="md:col-span-2 lg:col-span-3 border-dashed"><CardContent className="p-12 text-center">
                <UtensilsCrossed className="w-10 h-10 mx-auto mb-3 text-muted-foreground" />
                <p className="text-muted-foreground mb-4">No menu items yet</p>
                <Button onClick={openNew} className="bg-primary text-primary-foreground"><Plus className="w-4 h-4 mr-1" /> Add your first item</Button>
              </CardContent></Card>
            )}
          </div>
        </TabsContent>
        <TabsContent value="cats" className="mt-6">
          <Card>
            <CardContent className="p-6">
              <div className="flex gap-2 mb-4">
                <Input placeholder="Category name" value={newCat} onChange={(e) => setNewCat(e.target.value)} />
                <Button onClick={addCategory} className="bg-secondary text-secondary-foreground"><Plus className="w-4 h-4" /></Button>
              </div>
              <div className="space-y-2">
                {categories.map((c) => (
                  <div key={c.id} className="flex items-center justify-between p-3 rounded-lg border">
                    <span className="font-medium">{c.name}</span>
                    <Button size="sm" variant="ghost" onClick={async () => {
                      if (confirm(`Delete category "${c.name}"? Items will become uncategorized.`)) {
                        await supabase.from("menu_categories").delete().eq("id", c.id);
                        load();
                      }
                    }}><Trash2 className="w-4 h-4 text-destructive" /></Button>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="deals" className="mt-6"><DealsManager businessId={business.id} items={items} onChanged={load} /></TabsContent>
      </Tabs>

      <Dialog open={showItem} onOpenChange={setShowItem}>
        <DialogContent>
          <DialogHeader><DialogTitle>{editing ? "Edit item" : "Add menu item"}</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div><Label>Name *</Label><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
            <div><Label>Description</Label><Textarea rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Price (PKR) *</Label><Input type="number" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} /></div>
              <div><Label>Category</Label>
                <Select value={form.category_id} onValueChange={(v) => setForm({ ...form, category_id: v })}>
                  <SelectTrigger><SelectValue placeholder="None" /></SelectTrigger>
                  <SelectContent>{categories.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
            <div>
              <Label>Photo</Label>
              <div className="mt-1.5">
                <ImageUploadField
                  businessId={business.id}
                  value={form.image_url || null}
                  onChange={(url) => setForm({ ...form, image_url: url ?? "" })}
                />
              </div>
            </div>
            <div className="flex items-center gap-3"><Switch checked={form.is_featured} onCheckedChange={(c) => setForm({ ...form, is_featured: c })} /> <span className="text-sm">Mark as featured</span></div>
            <Button onClick={saveItem} className="w-full bg-primary text-primary-foreground">{editing ? "Save changes" : "Add item"}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function QrManager({ business, limits, usage }: { business: Business; limits: PlanLimits | null; usage: SubscriptionUsage | null }) {
  const [codes, setCodes] = useState<QrCode[]>([]);
  const atTableLimit = !!limits?.maxTables && (usage?.tablesUsed ?? codes.length) >= limits.maxTables;
  const [tableNum, setTableNum] = useState("");
  const [label, setLabel] = useState("");
  const [printTarget, setPrintTarget] = useState<QrCode | null>(null);
  const [bulkCount, setBulkCount] = useState("");
  const [bulkGenerating, setBulkGenerating] = useState(false);

  const load = useCallback(async () => {
    const { data } = await supabase.from("qr_codes").select("*").eq("business_id", business.id);
    if (data) setCodes(data as QrCode[]);
  }, [business.id]);
  useEffect(() => { load(); }, [load]);

  const add = async () => {
    const parsed = qrCodeFormSchema.safeParse({ table_number: tableNum, label });
    if (!parsed.success) return toast.error(firstZodError(parsed));
    const { error } = await supabase.from("qr_codes").insert({
      business_id: business.id, table_number: tableNum, label: label || `Table ${tableNum}`,
    });
    if (error) toast.error(error.message); else { setTableNum(""); setLabel(""); load(); toast.success("QR code created"); }
  };
  const remove = async (id: string) => {
    if (!confirm("Delete this QR code?")) return;
    await supabase.from("qr_codes").delete().eq("id", id); load();
  };

  // A qr_codes.id is permanent by design (so the same printed code keeps
  // working across visits), which also means anyone who saves or forwards
  // the link can place an order for that table from anywhere, not just
  // someone physically there. There's no way to tell those two cases apart
  // from the request alone, so this is the actual mitigation: retire the
  // old id (any saved/shared link stops resolving at all — see
  // resolve_qr_code/trg_resolve_order_table) and mint a fresh one for the
  // same table to reprint. Delete-then-insert (not the other order) so a
  // business already at its table cap doesn't get rejected replacing one
  // it already has — orders.qr_code_id is ON DELETE SET NULL, so past
  // orders placed through the old code keep their table_number untouched.
  const regenerate = async (q: QrCode) => {
    if (!confirm(`Regenerate the QR code for "${q.label}"? The current printed code will stop working immediately — you'll need to print and place the new one.`)) return;
    const { error: delErr } = await supabase.from("qr_codes").delete().eq("id", q.id);
    if (delErr) return toast.error(delErr.message);
    const { data: created, error: insErr } = await supabase.from("qr_codes")
      .insert({ business_id: business.id, table_number: q.table_number, label: q.label })
      .select()
      .single();
    load();
    if (insErr) return toast.error(`Old code removed, but couldn't create the replacement: ${insErr.message}`);
    toast.success("QR code regenerated — the old link no longer works. Print the new one now.");
    setPrintTarget(created as QrCode);
  };

  // Generates one QR code per table, continuing after the highest existing
  // numeric table number — so running this again to add more tables later
  // never collides with or overwrites QR codes that are already printed.
  const bulkGenerate = async () => {
    const count = Math.floor(Number(bulkCount));
    if (!count || count < 1) return toast.error("Enter how many tables you need");
    if (count > 100) return toast.error("Generate at most 100 at a time");

    setBulkGenerating(true);
    try {
      const existingNumbers = codes
        .map((c) => parseInt(c.table_number, 10))
        .filter((n) => Number.isFinite(n));
      const startFrom = existingNumbers.length ? Math.max(...existingNumbers) + 1 : 1;

      const payload = Array.from({ length: count }, (_, i) => {
        const n = startFrom + i;
        return { business_id: business.id, table_number: String(n), label: `Table ${n}` };
      });

      const { error } = await supabase.from("qr_codes").insert(payload);
      if (error) throw error;
      toast.success(`Generated QR codes for tables ${startFrom}–${startFrom + count - 1}`);
      setBulkCount("");
      load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't generate QR codes");
    } finally {
      setBulkGenerating(false);
    }
  };

  return (
    <div>
      <div className="mb-6">
        <h1 className="font-display text-3xl font-bold">QR Codes</h1>
        <p className="text-muted-foreground mt-1">Print & place on tables. Customers scan to order.</p>
      </div>
      <Card className="mb-6 border-accent/40 bg-accent/5"><CardContent className="p-5 text-sm">
        <div className="grid sm:grid-cols-2 gap-5">
          <div>
            <div className="font-semibold mb-2">How to generate &amp; print</div>
            <ol className="space-y-1.5 text-muted-foreground list-decimal list-inside">
              <li>Enter a table number below and click <span className="text-foreground font-medium">Create</span>.</li>
              <li>Click <span className="text-foreground font-medium">Print</span> on that table's card and pick a style.</li>
              <li>Download as PNG or PDF and print it — place it on the table. No design tool needed.</li>
            </ol>
          </div>
          <div>
            <div className="font-semibold mb-2 flex items-center gap-1.5"><ShieldCheck className="w-4 h-4 text-secondary" /> How secure is it</div>
            <ul className="space-y-1.5 text-muted-foreground list-disc list-inside">
              <li>Each QR code is a random, unguessable link — not a typed table number, so no one can order for a different table by editing the URL.</li>
              <li>The table is verified on our server every time an order is placed, never trusted from the customer's browser.</li>
              <li>Only one active order is allowed per table at a time, so two customers can't order for the same table simultaneously.</li>
              <li>A table's link doesn't expire on its own, so if one ever gets saved or forwarded somewhere it shouldn't, hit <span className="inline-flex items-center gap-0.5 text-foreground font-medium">Regenerate <RefreshCw className="w-3 h-3" /></span> on that table — the old link stops working immediately and you print a fresh one.</li>
            </ul>
          </div>
        </div>
      </CardContent></Card>
      {atTableLimit && (
        <div className="mb-6 flex items-center gap-3 rounded-xl border border-accent/40 bg-accent/10 p-4">
          <TriangleAlert className="w-5 h-5 text-accent shrink-0" />
          <div className="flex-1 text-sm">
            Your plan allows up to <strong>{limits?.maxTables}</strong> tables. Contact us to add more.
          </div>
          <a href={whatsappLink("Hi! I need more tables on my QuickWaiterz plan.")} target="_blank" rel="noreferrer">
            <Button size="sm" variant="outline">Contact us</Button>
          </a>
        </div>
      )}
      <Card className="mb-6"><CardContent className="p-5 space-y-4">
        <div>
          <div className="text-xs font-medium text-muted-foreground mb-2">Add one table</div>
          <div className="grid sm:grid-cols-3 gap-3">
            <Input placeholder="Table number (e.g. 1)" value={tableNum} onChange={(e) => setTableNum(e.target.value)} />
            <Input placeholder="Label (optional)" value={label} onChange={(e) => setLabel(e.target.value)} />
            <Button onClick={add} className="bg-primary text-primary-foreground"><Plus className="w-4 h-4 mr-1" /> Create</Button>
          </div>
        </div>
        <div className="border-t pt-4">
          <div className="text-xs font-medium text-muted-foreground mb-2">Or generate several at once</div>
          <div className="grid sm:grid-cols-3 gap-3">
            <Input
              type="number"
              min={1}
              max={100}
              placeholder="Number of tables (e.g. 10)"
              value={bulkCount}
              onChange={(e) => setBulkCount(e.target.value)}
              className="sm:col-span-2"
            />
            <Button onClick={bulkGenerate} disabled={bulkGenerating} variant="outline">
              {bulkGenerating ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <QrIcon className="w-4 h-4 mr-1" />}
              Generate
            </Button>
          </div>
          <p className="text-xs text-muted-foreground mt-1.5">
            Each table gets its own separate QR code — this picks up numbering right after your highest existing table, so it's safe to run again later when you add more tables.
          </p>
        </div>
      </CardContent></Card>
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {codes.map((q) => {
          // Uses the QR row's own unguessable id, not the human-readable
          // table number — table_number is resolved server-side from this
          // id, so no one can claim to be at a table just by editing the
          // URL (see supabase/migrations/20260710020000_qr_verified_table_number.sql).
          const url = `${getAppOrigin()}/${business.slug}/menu?qr=${q.id}`;
          return (
            <Card key={q.id}><CardContent className="p-5 text-center">
              <div className="bg-white p-4 rounded-xl inline-block mb-3 shadow-soft">
                <QRCodeSVG value={url} size={150} />
              </div>
              <div className="font-semibold">{q.label}</div>
              <div className="text-xs text-muted-foreground mb-3 truncate">{url}</div>
              <div className="flex items-center justify-center gap-2">
                <Button size="sm" variant="outline" onClick={() => setPrintTarget(q)}>
                  <Printer className="w-4 h-4 mr-1" /> Print
                </Button>
                <Button size="sm" variant="ghost" onClick={() => regenerate(q)} title="Invalidate this link and issue a new one">
                  <RefreshCw className="w-4 h-4" />
                </Button>
                <Button size="sm" variant="ghost" onClick={() => remove(q.id)}><Trash2 className="w-4 h-4 text-destructive" /></Button>
              </div>
            </CardContent></Card>
          );
        })}
        {codes.length === 0 && (
          <Card className="sm:col-span-2 lg:col-span-3 border-dashed"><CardContent className="p-12 text-center">
            <QrIcon className="w-10 h-10 mx-auto mb-3 text-muted-foreground" />
            <p className="text-muted-foreground">No QR codes yet. Create one above to get started.</p>
          </CardContent></Card>
        )}
      </div>
      {printTarget && (
        <QrPrintDialog
          open={!!printTarget}
          onOpenChange={(o) => !o && setPrintTarget(null)}
          businessName={business.name}
          tableLabel={printTarget.table_number}
          qrUrl={`${getAppOrigin()}/${business.slug}/menu?qr=${printTarget.id}`}
        />
      )}
    </div>
  );
}

// Order counts are bucketed by local hour-of-day into named service
// windows — "Late Night" exists so an order placed at 2am doesn't just
// silently vanish from the chart (every hour has exactly one home).
const HOUR_BUCKETS: Array<{ label: string; test: (h: number) => boolean }> = [
  { label: "Morning · 6–11am", test: (h) => h >= 6 && h < 11 },
  { label: "Lunch · 11am–3pm", test: (h) => h >= 11 && h < 15 },
  { label: "Evening · 3–7pm", test: (h) => h >= 15 && h < 19 },
  { label: "Dinner · 7–11pm", test: (h) => h >= 19 && h < 23 },
  { label: "Late Night · 11pm–6am", test: (h) => h >= 23 || h < 6 },
];

// `previous === 0` has no baseline to divide by — "New" instead of a
// misleading/undefined percentage. Silent (no line at all) only when both
// periods are genuinely zero, so an empty stat card doesn't grow a stray
// "New" badge on a business's very first day.
function PeriodDelta({ current, previous }: { current: number; previous: number }) {
  if (previous === 0) {
    if (current === 0) return null;
    return (
      <div className="flex items-center gap-1 text-xs font-medium text-accent mt-1.5">
        <TrendingUp className="w-3 h-3" /> New vs previous period
      </div>
    );
  }
  const pct = ((current - previous) / previous) * 100;
  const isUp = pct >= 0;
  const Icon = isUp ? TrendingUp : TrendingDown;
  return (
    <div className={cn("flex items-center gap-1 text-xs font-medium mt-1.5", isUp ? "text-green-600" : "text-destructive")}>
      <Icon className="w-3 h-3" />
      {isUp ? "+" : ""}{pct.toFixed(0)}% vs previous period
    </div>
  );
}

type RangePreset = "today" | "week" | "month" | "custom";

// All non-custom presets are rolling windows ending "now" — "This week"
// keeps the app's original default (7 calendar days including today).
function computeRange(preset: RangePreset, custom: DateRange | undefined): { since: Date; until: Date; label: string } {
  const now = new Date();
  if (preset === "today") {
    const since = new Date(); since.setHours(0, 0, 0, 0);
    return { since, until: now, label: "Today" };
  }
  if (preset === "month") {
    const since = new Date(); since.setDate(since.getDate() - 29); since.setHours(0, 0, 0, 0);
    return { since, until: now, label: "Last 30 days" };
  }
  if (preset === "custom" && custom?.from) {
    const since = new Date(custom.from); since.setHours(0, 0, 0, 0);
    const until = new Date(custom.to ?? custom.from); until.setHours(23, 59, 59, 999);
    const label = custom.to && custom.to.getTime() !== custom.from.getTime()
      ? `${format(since, "MMM d")} – ${format(until, "MMM d, yyyy")}`
      : format(since, "MMM d, yyyy");
    return { since, until, label };
  }
  const since = new Date(); since.setDate(since.getDate() - 6); since.setHours(0, 0, 0, 0);
  return { since, until: now, label: "Last 7 days" };
}

// Shape returned by the get_business_analytics RPC. Numerics come back
// from Postgres as strings, hence the Number() coercions at the call site.
interface AnalyticsPayload {
  daily: Array<{ date: string; orders: number | string; revenue: number | string }>;
  top_items: Array<{ name: string; count: number | string; revenue: number | string }>;
  categories: Array<{ name: string; revenue: number | string }>;
  hours: Record<string, number | string>;
  totals: { orders: number | string; revenue: number | string };
  previous: { orders: number | string; revenue: number | string };
}

function Analytics({ business, limits }: { business: Business; limits: PlanLimits | null }) {
  const [data, setData] = useState<Array<{ date: string; orders: number; revenue: number }>>([]);
  const [topItems, setTopItems] = useState<Array<{ name: string; count: number; revenue: number }>>([]);
  const [peakHours, setPeakHours] = useState<Array<{ label: string; count: number }>>([]);
  const [categoryBreakdown, setCategoryBreakdown] = useState<Array<{ name: string; revenue: number }>>([]);
  const [totals, setTotals] = useState<{ orders: number; revenue: number }>({ orders: 0, revenue: 0 });
  const [prevPeriod, setPrevPeriod] = useState<{ orders: number; revenue: number } | null>(null);
  const [todayCount, setTodayCount] = useState<number | null>(null);
  const [rangePreset, setRangePreset] = useState<RangePreset>("week");
  const [customRange, setCustomRange] = useState<DateRange | undefined>();
  const isTodayOnly = limits?.analyticsLevel === "today_only";
  const { since, until, label: rangeLabel } = useMemo(
    () => computeRange(rangePreset, customRange),
    [rangePreset, customRange]
  );

  useEffect(() => {
    if (isTodayOnly) {
      const todayStart = new Date(); todayStart.setHours(0, 0, 0, 0);
      supabase.from("orders").select("id", { count: "exact", head: true })
        .eq("business_id", business.id).gte("created_at", todayStart.toISOString()).neq("status", "cancelled")
        .then(({ count }) => setTodayCount(count ?? 0));
      return;
    }
    (async () => {
      // One RPC that aggregates in Postgres, rather than pulling every
      // order and order_item into the browser to sum them here. For a
      // busy venue on a 30-day range that was megabytes per range change
      // and could outrun the 8s statement timeout; this is a few hundred
      // bytes. See 20260807030000_server_side_analytics.sql.
      const { data: a, error } = await supabase.rpc("get_business_analytics", {
        p_business_id: business.id,
        p_since: since.toISOString(),
        p_until: until.toISOString(),
        p_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Karachi",
      });
      if (error) { toast.error(error.message); return; }
      const res = a as unknown as AnalyticsPayload | null;
      if (!res) return;

      setData(
        res.daily.map((d) => {
          // Build the label from the date parts directly — new Date("2026-08-07")
          // parses as UTC midnight, which renders as the previous day for
          // anyone behind UTC.
          const [y, m, day] = d.date.split("-").map(Number);
          return {
            date: format(new Date(y, m - 1, day), "MMM dd"),
            orders: Number(d.orders),
            revenue: Number(d.revenue),
          };
        })
      );
      setTopItems(res.top_items.map((i) => ({ name: i.name, count: Number(i.count), revenue: Number(i.revenue) })));
      setCategoryBreakdown(res.categories.map((c) => ({ name: c.name, revenue: Number(c.revenue) })));

      // The RPC returns raw hour-of-day counts so HOUR_BUCKETS stays the
      // only definition of what counts as "Lunch" — bucketing happens here.
      const buckets = HOUR_BUCKETS.map((b) => ({ label: b.label, count: 0 }));
      Object.entries(res.hours).forEach(([hour, count]) => {
        const i = HOUR_BUCKETS.findIndex((b) => b.test(Number(hour)));
        if (i !== -1) buckets[i].count += Number(count);
      });
      setPeakHours(buckets);

      setTotals({ orders: Number(res.totals.orders), revenue: Number(res.totals.revenue) });
      setPrevPeriod({ orders: Number(res.previous.orders), revenue: Number(res.previous.revenue) });
    })();
  }, [business.id, isTodayOnly, since, until]);

  if (isTodayOnly) {
    return (
      <div>
        <div className="mb-6">
          <h1 className="font-display text-3xl font-bold">Analytics</h1>
          <p className="text-muted-foreground mt-1">Today</p>
        </div>
        <Card className="max-w-sm">
          <CardContent className="p-5">
            <div className="text-xs text-muted-foreground">Today's Orders</div>
            <div className="font-mono text-3xl font-bold mt-1">{todayCount ?? "—"}</div>
          </CardContent>
        </Card>
        <div className="mt-6 flex items-center gap-3 rounded-xl border border-accent/40 bg-accent/10 p-4 max-w-lg">
          <TriangleAlert className="w-5 h-5 text-accent shrink-0" />
          <div className="flex-1 text-sm">
            Full analytics — revenue, daily trends, peak hours and top-selling items — come with the full plan.
          </div>
          <a href={whatsappLink("Hi! I'd like full analytics on my QuickWaiterz plan.")} target="_blank" rel="noreferrer">
            <Button size="sm" variant="outline">Contact us</Button>
          </a>
        </div>
      </div>
    );
  }

  // Straight from the server aggregate rather than re-summing the daily
  // series — the daily buckets are grouped by local calendar day, so an
  // order sitting right on a range boundary can legitimately fall outside
  // them while still belonging to the range.
  const total = totals.revenue;
  const orderTotal = totals.orders;

  const downloadReport = () => {
    const row = (cells: Array<string | number>) =>
      cells.map((c) => {
        const s = String(c);
        return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      }).join(",");
    const lines = [
      row(["QuickWaiterz Analytics Report"]),
      row(["Business", business.name]),
      row(["Range", rangeLabel]),
      "",
      row(["Summary"]),
      row(["Total Orders", orderTotal]),
      row(["Total Revenue (PKR)", total]),
      row(["Avg Order (PKR)", orderTotal ? Math.round(total / orderTotal) : 0]),
      "",
      row(["Daily Orders"]),
      row(["Date", "Orders", "Revenue (PKR)"]),
      ...data.map((d) => row([d.date, d.orders, d.revenue])),
      "",
      row(["Top Items"]),
      row(["Rank", "Item", "Sold", "Revenue (PKR)"]),
      ...topItems.map((it, i) => row([i + 1, it.name, it.count, it.revenue])),
      "",
      row(["Category Breakdown"]),
      row(["Category", "Revenue (PKR)"]),
      ...categoryBreakdown.map((c) => row([c.name, c.revenue])),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `quickwaiterz-analytics-${format(new Date(), "yyyy-MM-dd")}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold">Analytics</h1>
          <p className="text-muted-foreground mt-1">{rangeLabel}</p>
        </div>
        <div className="flex items-center gap-2">
          <Tabs value={rangePreset} onValueChange={(v) => setRangePreset(v as RangePreset)}>
            <TabsList>
              <TabsTrigger value="today">Today</TabsTrigger>
              <TabsTrigger value="week">This week</TabsTrigger>
              <TabsTrigger value="month">This month</TabsTrigger>
              <TabsTrigger value="custom">Custom</TabsTrigger>
            </TabsList>
          </Tabs>
          {rangePreset === "custom" && (
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="outline" size="sm" className="font-mono">
                  {customRange?.from
                    ? `${format(customRange.from, "MMM d")}${customRange.to ? " – " + format(customRange.to, "MMM d") : ""}`
                    : "Pick dates"}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0" align="end">
                <Calendar
                  mode="range"
                  selected={customRange}
                  onSelect={setCustomRange}
                  numberOfMonths={2}
                  disabled={{ after: new Date() }}
                />
              </PopoverContent>
            </Popover>
          )}
          <Button variant="outline" size="sm" onClick={downloadReport} className="gap-1.5">
            <Download className="w-4 h-4" /> Download report
          </Button>
        </div>
      </div>
      <div className="grid sm:grid-cols-3 gap-4 mb-6">
        <Card><CardContent className="p-5">
          <div className="text-xs text-muted-foreground">Total Orders</div>
          <div className="font-mono text-3xl font-bold mt-1">{orderTotal}</div>
          {prevPeriod && <PeriodDelta current={orderTotal} previous={prevPeriod.orders} />}
        </CardContent></Card>
        <Card><CardContent className="p-5">
          <div className="text-xs text-muted-foreground">Total Revenue</div>
          <div className="font-mono text-3xl font-bold mt-1">PKR {total.toLocaleString()}</div>
          {prevPeriod && <PeriodDelta current={total} previous={prevPeriod.revenue} />}
        </CardContent></Card>
        <Card><CardContent className="p-5">
          <div className="text-xs text-muted-foreground">Avg Order</div>
          <div className="font-mono text-3xl font-bold mt-1">PKR {orderTotal ? Math.round(total / orderTotal).toLocaleString() : 0}</div>
          {prevPeriod && (
            <PeriodDelta
              current={orderTotal ? total / orderTotal : 0}
              previous={prevPeriod.orders ? prevPeriod.revenue / prevPeriod.orders : 0}
            />
          )}
        </CardContent></Card>
      </div>
      <Card><CardContent className="p-6">
        <h3 className="font-semibold mb-4">Daily Orders</h3>
        <div className="space-y-2">
          {(() => {
            const maxOrders = Math.max(...data.map((x) => x.orders), 1);
            return data.map((d) => {
              // A day with 0 orders still gets a small baseline width so the
              // gray track isn't mistaken for a full-width bar — the actual
              // value bar (or its absence) needs to stay visually distinct
              // from the track itself.
              const pct = d.orders > 0 ? (d.orders / maxOrders) * 100 : 6;
              return (
                <div key={d.date} className="flex items-center gap-3">
                  <div className="w-16 text-xs text-muted-foreground">{d.date}</div>
                  <div className="flex-1 h-8 bg-muted rounded-md overflow-hidden">
                    <div
                      className={cn("h-full rounded-md transition-all", d.orders > 0 ? "bg-gradient-warm" : "bg-muted-foreground/25")}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="w-24 text-right text-sm font-mono">{d.orders} · PKR {d.revenue.toLocaleString()}</div>
                </div>
              );
            });
          })()}
        </div>
      </CardContent></Card>
      <Card className="mt-6"><CardContent className="p-6">
        <h3 className="font-semibold mb-4">Top Items</h3>
        {topItems.length === 0 ? (
          <p className="text-sm text-muted-foreground">No items sold in this period yet.</p>
        ) : (
          <div className="space-y-3">
            {topItems.map((it, i) => (
              <div key={it.name} className="flex items-center gap-3">
                <div className="w-5 text-sm font-mono text-muted-foreground">{i + 1}</div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium truncate">{it.name}</div>
                  <div className="text-xs text-muted-foreground">{it.count} sold</div>
                </div>
                <div className="text-sm font-mono font-semibold shrink-0">PKR {it.revenue.toLocaleString()}</div>
              </div>
            ))}
          </div>
        )}
      </CardContent></Card>
      <Card className="mt-6"><CardContent className="p-6">
        <h3 className="font-semibold mb-4">Peak Hours</h3>
        <div className="space-y-2">
          {(() => {
            const maxCount = Math.max(...peakHours.map((h) => h.count), 1);
            const peakCount = Math.max(...peakHours.map((h) => h.count), 0);
            return peakHours.map((h) => {
              const isPeak = h.count > 0 && h.count === peakCount;
              const pct = h.count > 0 ? (h.count / maxCount) * 100 : 6;
              return (
                <div key={h.label} className="flex items-center gap-3">
                  <div className="w-36 shrink-0 text-xs text-muted-foreground flex items-center gap-1.5">
                    {h.label}
                    {isPeak && <span className="text-[10px] font-semibold text-accent">· Peak</span>}
                  </div>
                  <div className="flex-1 h-8 bg-muted rounded-md overflow-hidden">
                    <div
                      className={cn(
                        "h-full rounded-md transition-all",
                        h.count === 0 ? "bg-muted-foreground/25" : isPeak ? "bg-gradient-warm" : "bg-accent/40"
                      )}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="w-10 text-right text-sm font-mono">{h.count}</div>
                </div>
              );
            });
          })()}
        </div>
      </CardContent></Card>
      <Card className="mt-6"><CardContent className="p-6">
        <h3 className="font-semibold mb-4">Category Breakdown</h3>
        {categoryBreakdown.length === 0 ? (
          <p className="text-sm text-muted-foreground">No category data for this period yet.</p>
        ) : (
          <div className="space-y-2">
            {(() => {
              const maxRevenue = Math.max(...categoryBreakdown.map((c) => c.revenue), 1);
              const categoryTotal = categoryBreakdown.reduce((s, c) => s + c.revenue, 0) || 1;
              return categoryBreakdown.map((c) => {
                const pct = (c.revenue / maxRevenue) * 100;
                const share = Math.round((c.revenue / categoryTotal) * 100);
                return (
                  <div key={c.name} className="flex items-center gap-3">
                    <div className="w-32 shrink-0 text-xs text-muted-foreground truncate">{c.name}</div>
                    <div className="flex-1 h-8 bg-muted rounded-md overflow-hidden">
                      <div className="h-full bg-gradient-warm rounded-md transition-all" style={{ width: `${pct}%` }} />
                    </div>
                    <div className="w-36 text-right text-sm font-mono shrink-0">PKR {c.revenue.toLocaleString()} · {share}%</div>
                  </div>
                );
              });
            })()}
          </div>
        )}
      </CardContent></Card>
    </div>
  );
}

function SettingsPanel({ business, onUpdate }: { business: Business; onUpdate: (b: Business) => void }) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { limits, loading: subscriptionLoading } = useSubscriptionLimits(business.id);
  const [form, setForm] = useState<{ name: string; tagline: string; description: string; phone: string; address: string; cover_image_url: string; theme_preset: ThemePresetKey }>({
    name: business.name, tagline: "", description: "", phone: "", address: "", cover_image_url: "", theme_preset: "warm_classic",
  });
  useEffect(() => {
    supabase.from("businesses").select("name,tagline,description,phone,address,cover_image_url,theme_preset").eq("id", business.id).single().then(({ data }) => {
      if (data) setForm({
        name: data.name, tagline: data.tagline ?? "", description: data.description ?? "",
        phone: data.phone ?? "", address: data.address ?? "", cover_image_url: data.cover_image_url ?? "",
        theme_preset: (data.theme_preset as ThemePresetKey) ?? "warm_classic",
      });
    });
  }, [business.id]);

  const save = async () => {
    const parsed = businessSettingsSchema.safeParse(form);
    if (!parsed.success) return toast.error(firstZodError(parsed));
    const { error } = await supabase.from("businesses").update(form).eq("id", business.id);
    if (error) toast.error(error.message);
    else { toast.success("Saved"); onUpdate({ ...business, name: form.name }); }
  };
  const [deleteConfirmation, setDeleteConfirmation] = useState("");
  const [deletingAccount, setDeletingAccount] = useState(false);
  const deleteAccount = async () => {
    if (deleteConfirmation !== "DELETE") return;
    setDeletingAccount(true);
    try {
      const { data, error } = await supabase.functions.invoke("delete-account", {
        body: { confirmation: deleteConfirmation },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      await supabase.auth.signOut();
      toast.success("Your account and its data have been deleted.");
      navigate("/");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't delete your account. Please try again.");
    } finally {
      setDeletingAccount(false);
    }
  };
  const subscriptionStatusLabel =
    limits?.status === "pending" ? "Awaiting activation"
    : limits?.isLocked ? "Paused"
    : limits?.status === "trialing" || limits?.status === "active" ? "Active"
    : limits?.status?.replace(/_/g, " ") ?? "Unavailable";

  return (
    <div className="max-w-2xl">
      <div className="mb-6">
        <h1 className="font-display text-3xl font-bold">Settings</h1>
        <p className="text-muted-foreground mt-1">Manage your business profile</p>
      </div>
      <Card><CardContent className="p-6 space-y-4">
        <div><Label>Business Name</Label><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
        <div><Label>Tagline</Label><Input value={form.tagline} onChange={(e) => setForm({ ...form, tagline: e.target.value })} /></div>
        <div><Label>Description</Label><Textarea rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
        <div><Label>Phone</Label><Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
        <div><Label>Address</Label><Input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></div>
        <div>
          <Label>Cover Photo</Label>
          <div className="mt-1.5">
            <ImageUploadField
              businessId={business.id}
              value={form.cover_image_url || null}
              onChange={(url) => setForm({ ...form, cover_image_url: url ?? "" })}
              aspect="aspect-video"
            />
          </div>
        </div>
        <Button onClick={save} className="bg-primary text-primary-foreground">Save Changes</Button>
      </CardContent></Card>

      <PaymentSettingsCard businessId={business.id} />

      <Card className="mt-6"><CardContent className="p-6">
        <h2 className="font-display text-lg font-semibold">Account</h2>
        <p className="text-sm text-muted-foreground mt-0.5">Your business account and subscription details.</p>
        <dl className="mt-4 divide-y rounded-lg border">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
            <dt className="text-sm text-muted-foreground">Business account email</dt>
            <dd className="text-sm font-medium break-all">{user?.email ?? "Unavailable"}</dd>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
            <dt className="text-sm text-muted-foreground">Current plan</dt>
            <dd className="text-sm font-medium">{subscriptionLoading ? "Loading…" : limits?.planName ?? "Unavailable"}</dd>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
            <dt className="text-sm text-muted-foreground">Plan status</dt>
            <dd className="text-sm font-medium capitalize">{subscriptionLoading ? "Loading…" : subscriptionStatusLabel}</dd>
          </div>
          {limits?.planType === "trial" && limits.trialEndsAt && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
              <dt className="text-sm text-muted-foreground">Free access ends</dt>
              <dd className="text-sm font-medium">{format(new Date(limits.trialEndsAt), "MMM d, yyyy")}</dd>
            </div>
          )}
        </dl>
      </CardContent></Card>

      <Card className="mt-6"><CardContent className="p-6">
        <div className="mb-4">
          <h2 className="font-display text-lg font-semibold">Menu Theme</h2>
          <p className="text-sm text-muted-foreground mt-0.5">
            How your public menu (/{business.slug}/menu) looks to customers. Changes apply the moment you save.
          </p>
        </div>
        <ThemePresetPicker value={form.theme_preset} onChange={(theme_preset) => setForm({ ...form, theme_preset })} />
        <Button onClick={save} className="bg-primary text-primary-foreground mt-4">Save Changes</Button>
      </CardContent></Card>

      <Card className="mt-6 border-destructive/40"><CardContent className="p-6">
        <h2 className="font-display text-lg font-semibold text-destructive">Delete account</h2>
        <p className="text-sm text-muted-foreground mt-1">
          Permanently deletes your account, business, menu, orders, QR codes, subscription data, notifications, and uploaded images. This cannot be undone.
        </p>
        <AlertDialog onOpenChange={(open) => { if (!open && !deletingAccount) setDeleteConfirmation(""); }}>
          <AlertDialogTrigger asChild>
            <Button variant="destructive" className="mt-4">Delete my account</Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete your account permanently?</AlertDialogTitle>
              <AlertDialogDescription>
                This cannot be undone. Type <strong>DELETE</strong> below to permanently erase your account and all business data.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <Input value={deleteConfirmation} onChange={(event) => setDeleteConfirmation(event.target.value)} placeholder="Type DELETE to confirm" autoComplete="off" />
            <AlertDialogFooter>
              <AlertDialogCancel disabled={deletingAccount}>Cancel</AlertDialogCancel>
              <AlertDialogAction asChild>
                <Button variant="destructive" disabled={deleteConfirmation !== "DELETE" || deletingAccount} onClick={deleteAccount}>
                  {deletingAccount ? <Loader2 className="w-4 h-4 animate-spin" /> : "Delete permanently"}
                </Button>
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </CardContent></Card>
    </div>
  );
}
