/*
 * /demo: the owner dashboard, open to anyone with no login.
 *
 * It looks like the real Dashboard (src/pages/Dashboard.tsx) but runs on a
 * sample cafe (Melbrew). The visitor scans the cafe's table QR with their
 * phone, orders like a customer, and the order lands on Live Orders here,
 * where they can move it along and mark it paid.
 *
 * Data: live orders come from get_demo_board() and are changed through
 * demo_set_order_status / demo_settle_order. Those three database functions
 * only ever touch the demo cafe's last 3 hours of orders and never return
 * phone numbers (see supabase/migrations/20261215000000_public_demo_board.sql).
 * The menu is read the same public way the customer menu reads it.
 * Everything else (menu edits, settings, analytics) is local to this page and
 * never saved.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Coffee, LayoutDashboard, UtensilsCrossed, ClipboardList, QrCode as QrIcon, BarChart3, Settings,
  ReceiptText, Wallet, Clock, ChefHat, Bell, CheckCircle, TrendingUp, Eye, Monitor, Plus, ScanLine,
  Trash2, Printer, ExternalLink, Smartphone, Loader2, MessageCircle, ArrowRight, ChevronDown, Banknote,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { format } from "date-fns";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { SEO } from "@/components/SEO";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { PaymentBadge } from "@/components/billing/PaymentActions";
import { PAYMENT_METHODS, PAYMENT_METHOD_LABEL, type PaymentMethod, type PaymentStatus } from "@/lib/payments";
import { THEME_PRESETS } from "@/lib/theme";
import { playNotificationSound, unlockNotificationAudio } from "@/lib/notificationSound";
import { getAppOrigin, whatsappLink } from "@/lib/site";
import { cn } from "@/lib/utils";

interface DemoOrder {
  id: string; token_number: number; customer_name: string; table_number: string | null; order_type: string;
  status: "pending" | "preparing" | "ready" | "completed" | "cancelled";
  total_amount: number; created_at: string;
  payment_status: PaymentStatus; payment_method: PaymentMethod | null;
  bill_requested_at: string | null; payment_claimed_at: string | null;
  order_items: Array<{ name: string; quantity: number; price: number; added_by_name: string | null; created_at: string }>;
}
interface DemoBoard {
  business: { name: string; slug: string };
  tables: Array<{ id: string; table_number: string; label: string }>;
  orders: DemoOrder[];
}
interface MenuCategory { id: string; name: string; display_order: number }
interface MenuItem {
  id: string; name: string; description: string | null; price: number; category_id: string | null;
  is_available: boolean; is_featured: boolean; image_url: string | null; is_deal?: boolean;
}

const NAV = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "orders", label: "Live Orders", icon: ClipboardList },
  { id: "billing", label: "Billing", icon: ReceiptText },
  { id: "menu", label: "Menu", icon: UtensilsCrossed },
  { id: "qr", label: "QR Codes", icon: QrIcon },
  { id: "analytics", label: "Analytics", icon: BarChart3 },
  { id: "settings", label: "Settings", icon: Settings },
];

const DEMO_NOTE = "This is the demo, so changes aren't saved. In your own account they go live instantly.";
const CONTACT_MESSAGE = "Hi! I tried the QuickWaiterz demo and I'd like it for my restaurant.";
const POLL_MS = 3000;

/** Polls the demo board, and toasts + chimes when a new order arrives. */
function useDemoBoard() {
  const [board, setBoard] = useState<DemoBoard | null>(null);
  const [failed, setFailed] = useState(false);
  const known = useRef<Set<string> | null>(null);

  const refresh = useCallback(async () => {
    const { data, error } = await supabase.rpc("get_demo_board");
    if (error || !data) { setFailed(true); return; }
    const next = data as unknown as DemoBoard;
    setFailed(false);
    if (known.current) {
      for (const o of next.orders) {
        if (!known.current.has(o.id)) {
          toast.success(`New order #${o.token_number}`, { description: o.table_number ? `Table ${o.table_number} · PKR ${Number(o.total_amount).toLocaleString()}` : undefined });
          playNotificationSound();
        }
      }
    }
    known.current = new Set(next.orders.map((o) => o.id));
    setBoard(next);
  }, []);

  useEffect(() => {
    refresh();
    const id = window.setInterval(() => { if (document.visibilityState === "visible") refresh(); }, POLL_MS);
    const onShow = () => { if (document.visibilityState === "visible") refresh(); };
    document.addEventListener("visibilitychange", onShow);
    return () => { window.clearInterval(id); document.removeEventListener("visibilitychange", onShow); };
  }, [refresh]);

  return { board, failed, refresh };
}

export default function Demo() {
  const { board, failed, refresh } = useDemoBoard();
  const [tab, setTab] = useState("orders");
  // Each visitor gets a random table, so two people trying the demo at once
  // don't land on the same table (a second phone at a table joins its open order).
  const [tableSeed] = useState(() => Math.random());
  const table = board?.tables.length ? board.tables[Math.floor(tableSeed * board.tables.length)] : null;
  const customerUrl = board && table ? `${getAppOrigin()}/${board.business.slug}/menu?qr=${table.id}` : null;
  const liveCount = board?.orders.filter((o) => ["pending", "preparing", "ready"].includes(o.status)).length ?? 0;

  if (!board) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 p-6 text-center">
        {failed ? (
          <>
            <p className="font-display text-2xl font-bold">The demo couldn't load</p>
            <p className="text-muted-foreground max-w-sm">Please refresh in a moment, or message us and we'll show you on a quick call.</p>
            <a href={whatsappLink(CONTACT_MESSAGE)} target="_blank" rel="noreferrer"><Button className="mt-2 bg-primary text-primary-foreground">Message us on WhatsApp</Button></a>
          </>
        ) : <Loader2 className="w-6 h-6 animate-spin" />}
      </div>
    );
  }

  return (
    <>
      <SEO
        title="Live demo | QuickWaiterz"
        description="Try the QuickWaiterz restaurant dashboard live. Scan the table QR, place an order from your phone and watch it reach the kitchen. No sign-up needed."
      />
      <div className="min-h-screen bg-muted/30 flex flex-col" onPointerDown={unlockNotificationAudio}>
        <DemoBar />
        <div className="flex flex-1 min-h-0">
          {/* Sidebar, as in the real dashboard */}
          <aside className="hidden lg:flex w-64 bg-card border-r flex-col">
            <div className="p-6 border-b">
              <div className="flex items-center gap-2 mb-1">
                <div className="w-8 h-8 rounded-lg bg-gradient-coffee flex items-center justify-center"><Coffee className="w-4 h-4 text-accent" /></div>
                <span className="font-display font-bold">QuickWaiterz</span>
              </div>
              <div className="text-xs text-muted-foreground mt-2 truncate">{board.business.name}</div>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {NAV.map((n) => (
                <button
                  key={n.id}
                  onClick={() => setTab(n.id)}
                  className={cn(
                    "w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition",
                    tab === n.id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  <n.icon className="w-4 h-4" /> {n.label}
                  {n.id === "orders" && liveCount > 0 && (
                    <Badge className="ml-auto bg-accent text-accent-foreground h-5 min-w-5 px-1.5 flex items-center justify-center text-xs">{liveCount}</Badge>
                  )}
                </button>
              ))}
            </nav>
            <div className="p-3 border-t space-y-1">
              <a href={`/${board.business.slug}`} target="_blank" rel="noreferrer" className="flex items-center gap-3 px-3 py-2 rounded-lg text-sm text-muted-foreground hover:bg-muted">
                <ExternalLink className="w-4 h-4" /> View public page
              </a>
            </div>
          </aside>

          <main className="flex-1 overflow-auto">
            <div className="bg-card border-b p-3 sticky top-0 z-10 lg:hidden">
              <Select value={tab} onValueChange={setTab}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {NAV.map((n) => (
                    <SelectItem key={n.id} value={n.id}>{n.label}{n.id === "orders" && liveCount > 0 ? ` (${liveCount})` : ""}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="p-4 sm:p-6 lg:p-10 max-w-7xl mx-auto">
              {(tab === "orders" || tab === "overview") && customerUrl && table && (
                <TryItCard url={customerUrl} tableLabel={table.label} hasOrders={board.orders.length > 0} />
              )}
              {tab === "overview" && <Overview board={board} onOpenOrders={() => setTab("orders")} />}
              {tab === "orders" && <LiveOrders board={board} refresh={refresh} />}
              {tab === "billing" && <Billing board={board} />}
              {tab === "menu" && <MenuTab slug={board.business.slug} />}
              {tab === "qr" && <QrTab board={board} />}
              {tab === "analytics" && <AnalyticsTab slug={board.business.slug} />}
              {tab === "settings" && <SettingsTab name={board.business.name} slug={board.business.slug} />}
            </div>
          </main>
        </div>
      </div>
    </>
  );
}

function DemoBar() {
  return (
    <div className="bg-gradient-coffee text-primary-foreground">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 flex items-center gap-3">
        <span className="hidden sm:inline-flex h-2 w-2 rounded-full bg-accent animate-pulse shrink-0" />
        <p className="text-sm flex-1 min-w-0">
          <span className="font-semibold">Live demo</span>
          <span className="text-primary-foreground/70"> · Melbrew is a sample cafe. This is the dashboard you get.</span>
        </p>
        <a href={whatsappLink(CONTACT_MESSAGE)} target="_blank" rel="noreferrer" className="shrink-0">
          <Button size="sm" className="bg-accent text-accent-foreground hover:bg-accent-hover">
            <MessageCircle className="w-4 h-4 sm:mr-1.5" /><span className="hidden sm:inline">Get this for your restaurant</span>
          </Button>
        </a>
      </div>
    </div>
  );
}

function TryItCard({ url, tableLabel, hasOrders }: { url: string; tableLabel: string; hasOrders: boolean }) {
  return (
    <Card className="mb-8 overflow-hidden border-accent/40">
      <CardContent className="p-0 flex flex-col md:flex-row">
        <div className="flex-1 p-5 sm:p-6">
          <h2 className="font-display text-2xl font-bold">Try it as a customer</h2>
          <p className="text-muted-foreground mt-1 text-sm">Order from Melbrew's menu on your own phone and watch it reach the kitchen here.</p>
          <ol className="mt-4 space-y-2.5 text-sm">
            {[
              <><span className="hidden md:inline">Scan the QR with your phone camera</span><span className="md:hidden">Tap <strong>Open the customer menu</strong> below</span>. No app needed.</>,
              <>Add a couple of items and place the order.</>,
              <>Come back here: it appears in <strong>Live Orders</strong>. Tap Start, Ready, then mark it paid, and watch the customer's screen update.</>,
            ].map((step, i) => (
              <li key={i} className="flex gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground text-xs font-bold">{i + 1}</span>
                <span className="pt-0.5">{step}</span>
              </li>
            ))}
          </ol>
          <a href={url} target="_blank" rel="noreferrer" className="inline-block mt-5">
            <Button className={cn(hasOrders ? "bg-card text-foreground border hover:bg-muted" : "bg-primary text-primary-foreground hover:bg-primary-hover")}>
              <Smartphone className="w-4 h-4 mr-1.5" /> Open the customer menu
            </Button>
          </a>
        </div>
        <div className="hidden md:flex flex-col items-center justify-center gap-2 bg-muted/50 border-l px-8 py-6">
          <div className="bg-white p-3 rounded-xl shadow-soft"><QRCodeSVG value={url} size={148} /></div>
          <div className="text-xs text-muted-foreground">{tableLabel} · scan with your phone</div>
        </div>
      </CardContent>
    </Card>
  );
}

function Overview({ board, onOpenOrders }: { board: DemoBoard; onOpenOrders: () => void }) {
  const revenue = board.orders.reduce((s, o) => s + Number(o.total_amount), 0);
  const active = board.orders.filter((o) => o.status === "pending" || o.status === "preparing").length;
  const cards = [
    { label: "Orders (last 3 hours)", value: board.orders.length, icon: ClipboardList, color: "bg-secondary/10 text-secondary" },
    { label: "Revenue (last 3 hours)", value: `PKR ${revenue.toLocaleString()}`, icon: TrendingUp, color: "bg-accent/15 text-accent" },
    { label: "Active Orders", value: active, icon: ChefHat, color: "bg-status-preparing/15 text-status-preparing" },
    { label: "Tables with a QR", value: board.tables.length, icon: QrIcon, color: "bg-primary/10 text-primary" },
  ];
  const slug = board.business.slug;
  return (
    <div>
      <div className="mb-8">
        <h1 className="font-display text-3xl font-bold">Welcome back 👋</h1>
        <p className="text-muted-foreground mt-1">Here's how {board.business.name} is doing today.</p>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        {cards.map((c) => (
          <Card key={c.label} className="border-border/60">
            <CardContent className="p-5">
              <div className={cn("w-10 h-10 rounded-xl flex items-center justify-center mb-3", c.color)}><c.icon className="w-5 h-5" /></div>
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
            <button onClick={onOpenOrders} className="text-left p-4 rounded-xl border hover:border-accent hover:shadow-soft transition">
              <ClipboardList className="w-5 h-5 text-accent mb-2" />
              <div className="font-semibold text-sm">Live Orders</div>
              <div className="text-xs text-muted-foreground">The kitchen screen</div>
            </button>
            <a href={`/${slug}`} target="_blank" rel="noreferrer" className="p-4 rounded-xl border hover:border-accent hover:shadow-soft transition">
              <Eye className="w-5 h-5 text-secondary mb-2" />
              <div className="font-semibold text-sm">View landing page</div>
              <div className="text-xs text-muted-foreground">/{slug}</div>
            </a>
            <a href={`/${slug}/display`} target="_blank" rel="noreferrer" className="p-4 rounded-xl border hover:border-accent hover:shadow-soft transition">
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

function LiveOrders({ board, refresh }: { board: DemoBoard; refresh: () => Promise<void> }) {
  const [busy, setBusy] = useState<string | null>(null);
  const orders = board.orders.filter((o) => ["pending", "preparing", "ready"].includes(o.status) || (o.status === "completed" && o.payment_status !== "paid"));

  const run = async (id: string, call: () => PromiseLike<{ error: { message: string } | null }>, done: string) => {
    setBusy(id);
    const { error } = await call();
    setBusy(null);
    if (error) { toast.error(error.message); return; }
    toast.success(done);
    await refresh();
  };
  const setStatus = (o: DemoOrder, status: "preparing" | "ready" | "completed") =>
    run(o.id, () => supabase.rpc("demo_set_order_status", { p_order_id: o.id, p_status: status }), `Order #${o.token_number} marked as ${status}`);
  const settle = (o: DemoOrder, method: PaymentMethod) =>
    run(o.id, () => supabase.rpc("demo_settle_order", { p_order_id: o.id, p_method: method }), `Order #${o.token_number} paid · ${PAYMENT_METHOD_LABEL[method]}`);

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
      <div className="grid md:grid-cols-2 xl:grid-cols-4 gap-4">
        {cols.map((col) => {
          const list = orders.filter((o) => o.status === col.status);
          return (
            <div key={col.status} className={cn("rounded-2xl border-2 p-4", col.color)}>
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2"><col.icon className="w-5 h-5" /><h2 className="font-display font-bold text-lg">{col.title}</h2></div>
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
                                {it.added_by_name && it.added_by_name !== o.customer_name && <span className="text-muted-foreground/60"> ({it.added_by_name})</span>}
                              </div>
                            ))}
                          </div>
                          <div className="text-sm font-semibold mb-3">PKR {Number(o.total_amount).toLocaleString()}</div>
                          {col.status === "pending" && (
                            <Button size="sm" disabled={busy === o.id} className="w-full bg-status-preparing hover:opacity-90 text-white" onClick={() => setStatus(o, "preparing")}>Start Preparing</Button>
                          )}
                          {col.status === "preparing" && (
                            <Button size="sm" disabled={busy === o.id} className="w-full bg-status-ready hover:opacity-90 text-white" onClick={() => setStatus(o, "ready")}>
                              <CheckCircle className="w-4 h-4 mr-1" /> Mark Ready
                            </Button>
                          )}
                          {col.status === "ready" && (
                            <Button size="sm" disabled={busy === o.id} className="w-full bg-primary text-primary-foreground" onClick={() => setStatus(o, "completed")}>
                              {o.payment_status === "paid" ? "Complete" : "Served · collect later"}
                            </Button>
                          )}
                          {o.payment_status !== "paid" && <DemoPayment order={o} busy={busy === o.id} onSettle={(m) => settle(o, m)} />}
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
    </div>
  );
}

/** "Cash received" when the customer asked to pay cash, otherwise "Mark paid", as on the real board. */
function DemoPayment({ order, busy, onSettle }: { order: DemoOrder; busy: boolean; onSettle: (m: PaymentMethod) => void }) {
  const others = (
    <DropdownMenuContent align="end" className="w-48">
      <DropdownMenuLabel>{order.payment_method === "cash" ? "Paid another way" : "Paid by"}</DropdownMenuLabel>
      <DropdownMenuSeparator />
      {PAYMENT_METHODS.filter((m) => order.payment_method !== "cash" || m !== "cash").map((m) => (
        <DropdownMenuItem key={m} onSelect={() => onSettle(m)}>{PAYMENT_METHOD_LABEL[m]}</DropdownMenuItem>
      ))}
    </DropdownMenuContent>
  );
  if (order.payment_method === "cash") {
    return (
      <div className="mt-2 flex gap-2">
        <Button size="sm" disabled={busy} className="flex-1 bg-status-ready text-white hover:opacity-90" onClick={() => onSettle("cash")}>
          <Banknote className="mr-1.5 h-4 w-4" /> Cash received
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild><Button size="sm" variant="outline" disabled={busy} aria-label="Paid another way"><ChevronDown className="h-4 w-4" /></Button></DropdownMenuTrigger>
          {others}
        </DropdownMenu>
      </div>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="outline" disabled={busy} className="mt-2 w-full">
          <Wallet className="mr-1.5 h-4 w-4" /> Mark paid <ChevronDown className="ml-auto h-4 w-4 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      {others}
    </DropdownMenu>
  );
}

function Billing({ board }: { board: DemoBoard }) {
  const list = [...board.orders].reverse();
  const paid = board.orders.filter((o) => o.payment_status === "paid").reduce((s, o) => s + Number(o.total_amount), 0);
  const due = board.orders.filter((o) => o.payment_status !== "paid").reduce((s, o) => s + Number(o.total_amount), 0);
  return (
    <div>
      <div className="mb-6">
        <h1 className="font-display text-3xl font-bold">Billing</h1>
        <p className="text-muted-foreground mt-1">Every bill, who has paid and how. Collected: PKR {paid.toLocaleString()} · Still to collect: PKR {due.toLocaleString()}</p>
      </div>
      <Card><CardContent className="p-0 divide-y">
        {list.length === 0 && <p className="p-8 text-center text-sm text-muted-foreground">No bills yet. Place an order from the customer menu to see one here.</p>}
        {list.map((o) => (
          <div key={o.id} className="flex items-center gap-4 p-4">
            <span className="font-mono text-lg font-bold w-12">#{o.token_number}</span>
            <div className="flex-1 min-w-0">
              <div className="text-sm font-medium truncate">{o.customer_name}{o.table_number ? ` · Table ${o.table_number}` : ""}</div>
              <div className="text-xs text-muted-foreground">{format(new Date(o.created_at), "h:mm a")} · {o.order_items.reduce((s, i) => s + i.quantity, 0)} items</div>
            </div>
            <PaymentBadge order={o} />
            <span className="font-mono text-sm font-semibold w-24 text-right">PKR {Number(o.total_amount).toLocaleString()}</span>
          </div>
        ))}
      </CardContent></Card>
    </div>
  );
}

/** The demo cafe's menu, read the same public way the customer menu reads it. */
function useDemoMenu(slug: string) {
  const [menu, setMenu] = useState<{ categories: MenuCategory[]; items: MenuItem[] } | null>(null);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data: biz } = await supabase.from("businesses").select("id").eq("slug", slug).maybeSingle();
      if (!biz) return;
      const [cats, items] = await Promise.all([
        supabase.from("menu_categories").select("*").eq("business_id", biz.id).eq("is_active", true).order("display_order"),
        supabase.from("menu_items").select("*").eq("business_id", biz.id).order("display_order"),
      ]);
      if (!cancelled) setMenu({ categories: (cats.data ?? []) as MenuCategory[], items: (items.data ?? []) as MenuItem[] });
    })();
    return () => { cancelled = true; };
  }, [slug]);
  return menu;
}

function MenuTab({ slug }: { slug: string }) {
  const menu = useDemoMenu(slug);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  if (!menu) return <div className="flex justify-center py-20"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>;
  const items = menu.items.filter((i) => !i.is_deal);
  const toggle = (id: string) => {
    setHidden((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
    toast(DEMO_NOTE);
  };
  return (
    <div>
      <div className="flex items-center justify-between mb-6 flex-wrap gap-3">
        <div>
          <h1 className="font-display text-3xl font-bold">Menu</h1>
          <p className="text-muted-foreground mt-1">{items.length} items · {menu.categories.length} categories</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => toast("Snap a photo of your paper menu and it's typed in for you.", { description: DEMO_NOTE })}><ScanLine className="w-4 h-4 mr-1" /> Scan Menu</Button>
          <Button onClick={() => toast(DEMO_NOTE)} className="bg-primary text-primary-foreground"><Plus className="w-4 h-4 mr-1" /> Add Item</Button>
        </div>
      </div>
      <Tabs defaultValue="items">
        <TabsList>
          <TabsTrigger value="items">Items</TabsTrigger>
          <TabsTrigger value="cats">Categories</TabsTrigger>
        </TabsList>
        <TabsContent value="items" className="mt-6">
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
            {items.map((it) => {
              const available = it.is_available && !hidden.has(it.id);
              return (
                <Card key={it.id} className={cn("overflow-hidden", !available && "opacity-60")}>
                  {it.image_url ? (
                    <img src={it.image_url} alt="" loading="lazy" className="w-full aspect-4/3 object-cover" />
                  ) : (
                    <div className="w-full aspect-4/3 bg-muted flex items-center justify-center"><UtensilsCrossed className="w-8 h-8 text-muted-foreground/50" /></div>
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
                        <Switch checked={available} onCheckedChange={() => toggle(it.id)} />
                        <span className="text-xs text-muted-foreground">{available ? "Available" : "Hidden"}</span>
                      </div>
                      <div className="flex gap-1">
                        <Button size="sm" variant="ghost" onClick={() => toast(DEMO_NOTE)}>Edit</Button>
                        <Button size="sm" variant="ghost" onClick={() => toast(DEMO_NOTE)}><Trash2 className="w-4 h-4 text-destructive" /></Button>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </TabsContent>
        <TabsContent value="cats" className="mt-6">
          <Card><CardContent className="p-6 space-y-2">
            {menu.categories.map((c) => (
              <div key={c.id} className="flex items-center justify-between p-3 rounded-lg border">
                <span className="font-medium">{c.name}</span>
                <span className="text-xs text-muted-foreground">{items.filter((i) => i.category_id === c.id).length} items</span>
              </div>
            ))}
          </CardContent></Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function QrTab({ board }: { board: DemoBoard }) {
  return (
    <div>
      <div className="mb-6">
        <h1 className="font-display text-3xl font-bold">QR Codes</h1>
        <p className="text-muted-foreground mt-1">One code per table. Customers scan it and their order arrives with the table number already on it.</p>
      </div>
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {board.tables.map((q) => {
          const url = `${getAppOrigin()}/${board.business.slug}/menu?qr=${q.id}`;
          return (
            <Card key={q.id}><CardContent className="p-5 text-center">
              <div className="bg-white p-4 rounded-xl inline-block mb-3 shadow-soft"><QRCodeSVG value={url} size={150} /></div>
              <div className="font-semibold">{q.label}</div>
              <div className="text-xs text-muted-foreground mb-3 truncate">{url}</div>
              <Button size="sm" variant="outline" onClick={() => toast("Prints a ready-to-cut sheet of table cards.", { description: DEMO_NOTE })}>
                <Printer className="w-4 h-4 mr-1" /> Print
              </Button>
            </CardContent></Card>
          );
        })}
      </div>
    </div>
  );
}

/** Analytics on sample numbers (the demo cafe has no real week of sales), using its real menu names. */
function AnalyticsTab({ slug }: { slug: string }) {
  const menu = useDemoMenu(slug);
  const days = useMemo(() => {
    const orders = [38, 44, 41, 52, 67, 81, 74];
    const today = new Date();
    return orders.map((n, i) => {
      const d = new Date(today); d.setDate(today.getDate() - (6 - i));
      return { date: format(d, "EEE d"), orders: n, revenue: n * 1340 };
    });
  }, []);
  const totalOrders = days.reduce((s, d) => s + d.orders, 0);
  const totalRevenue = days.reduce((s, d) => s + d.revenue, 0);
  const topItems = (menu?.items.filter((i) => !i.is_deal) ?? []).slice(0, 5).map((it, i) => {
    const count = [96, 81, 64, 52, 41][i];
    return { name: it.name, count, revenue: count * Number(it.price) };
  });
  const peak = [
    { label: "12 PM – 3 PM", count: 98 }, { label: "3 PM – 6 PM", count: 61 },
    { label: "6 PM – 9 PM", count: 142 }, { label: "9 PM – 12 AM", count: 96 },
  ];
  const bar = (value: number, max: number, strong: boolean) => (
    <div className="flex-1 h-8 bg-muted rounded-md overflow-hidden">
      <div className={cn("h-full rounded-md", strong ? "bg-gradient-warm" : "bg-accent/40")} style={{ width: `${(value / max) * 100}%` }} />
    </div>
  );
  const maxDay = Math.max(...days.map((d) => d.orders));
  const maxPeak = Math.max(...peak.map((p) => p.count));
  return (
    <div>
      <div className="mb-6">
        <h1 className="font-display text-3xl font-bold">Analytics</h1>
        <p className="text-muted-foreground mt-1">This week · sample numbers. Your account shows your real sales, and you can download a report.</p>
      </div>
      <div className="grid sm:grid-cols-3 gap-4 mb-6">
        {[
          { label: "Total Orders", value: totalOrders.toLocaleString() },
          { label: "Total Revenue", value: `PKR ${totalRevenue.toLocaleString()}` },
          { label: "Avg Order", value: `PKR ${Math.round(totalRevenue / totalOrders).toLocaleString()}` },
        ].map((c) => (
          <Card key={c.label}><CardContent className="p-5">
            <div className="text-xs text-muted-foreground">{c.label}</div>
            <div className="font-mono text-3xl font-bold mt-1">{c.value}</div>
          </CardContent></Card>
        ))}
      </div>
      <Card><CardContent className="p-6">
        <h3 className="font-semibold mb-4">Daily Orders</h3>
        <div className="space-y-2">
          {days.map((d) => (
            <div key={d.date} className="flex items-center gap-3">
              <div className="w-16 text-xs text-muted-foreground">{d.date}</div>
              {bar(d.orders, maxDay, true)}
              <div className="w-32 text-right text-sm font-mono">{d.orders} · PKR {d.revenue.toLocaleString()}</div>
            </div>
          ))}
        </div>
      </CardContent></Card>
      <Card className="mt-6"><CardContent className="p-6">
        <h3 className="font-semibold mb-4">Top Items</h3>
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
      </CardContent></Card>
      <Card className="mt-6"><CardContent className="p-6">
        <h3 className="font-semibold mb-4">Peak Hours</h3>
        <div className="space-y-2">
          {peak.map((h) => (
            <div key={h.label} className="flex items-center gap-3">
              <div className="w-36 shrink-0 text-xs text-muted-foreground flex items-center gap-1.5">
                {h.label}{h.count === maxPeak && <span className="text-[10px] font-semibold text-accent">· Peak</span>}
              </div>
              {bar(h.count, maxPeak, h.count === maxPeak)}
              <div className="w-10 text-right text-sm font-mono">{h.count}</div>
            </div>
          ))}
        </div>
      </CardContent></Card>
    </div>
  );
}

function SettingsTab({ name, slug }: { name: string; slug: string }) {
  return (
    <div>
      <div className="mb-6">
        <h1 className="font-display text-3xl font-bold">Settings</h1>
        <p className="text-muted-foreground mt-1">Your name, look and payment accounts. Change them any time; customers see it right away.</p>
      </div>
      <div className="grid lg:grid-cols-2 gap-6">
        <Card><CardContent className="p-6 space-y-4">
          <h3 className="font-semibold">Restaurant</h3>
          <div><Label>Name</Label><Input value={name} readOnly className="mt-1.5" /></div>
          <div><Label>Your menu link</Label><Input value={`${getAppOrigin()}/${slug}`} readOnly className="mt-1.5 font-mono text-sm" /></div>
          <Button onClick={() => toast(DEMO_NOTE)} className="bg-primary text-primary-foreground">Save changes</Button>
        </CardContent></Card>
        <Card><CardContent className="p-6">
          <h3 className="font-semibold mb-1">Menu look</h3>
          <p className="text-sm text-muted-foreground mb-4">Pick a style for the customer menu.</p>
          <div className="grid grid-cols-3 gap-3">
            {Object.entries(THEME_PRESETS).map(([key, preset], i) => (
              <button key={key} onClick={() => toast(DEMO_NOTE)} className={cn("rounded-xl border-2 p-3 text-left transition hover:border-accent", i === 0 ? "border-accent" : "border-border")}>
                <div className="h-10 rounded-md mb-2 flex items-end justify-end p-1.5 border" style={{ background: preset.background }}>
                  <span className="h-3 w-6 rounded-full" style={{ background: preset.accent }} />
                </div>
                <div className="text-xs font-medium">{preset.label}</div>
              </button>
            ))}
          </div>
        </CardContent></Card>
        <Card className="lg:col-span-2"><CardContent className="p-6 flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="flex-1">
            <h3 className="font-semibold">Payments</h3>
            <p className="text-sm text-muted-foreground mt-1">Add your Easypaisa, JazzCash, Raast or bank account. Customers see it on their bill, pay straight to you, and send a screenshot that you confirm with one tap.</p>
          </div>
          <a href={whatsappLink(CONTACT_MESSAGE)} target="_blank" rel="noreferrer" className="shrink-0">
            <Button className="bg-primary text-primary-foreground">Get your account <ArrowRight className="w-4 h-4 ml-1.5" /></Button>
          </a>
        </CardContent></Card>
      </div>
    </div>
  );
}
