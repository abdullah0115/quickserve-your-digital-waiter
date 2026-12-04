import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useSearchParams, useNavigate, Link } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { motion, AnimatePresence } from "framer-motion";
import { ArrowLeft, ShoppingCart, ClipboardList, Search, Plus, Minus, Trash2, UtensilsCrossed, Loader2, Check, WifiOff, X, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { supabase } from "@/integrations/supabase/client";
import { useCart } from "@/store/cart";
import { toast } from "sonner";
import { format } from "date-fns";
import { SEO } from "@/components/SEO";
import { SITE_URL } from "@/lib/site";
import { cn } from "@/lib/utils";
import { checkoutFormSchema, firstZodError } from "@/lib/validation";
import { addOrderToHistory } from "@/lib/orderHistory";
import { useMyOrders, ORDER_STATUS_LABEL, ACTIVE_ORDER_STATUSES } from "@/hooks/useMyOrders";
import { useOfflineOrderQueue } from "@/hooks/useOfflineOrderQueue";
import { useOfflineMenu, type Item } from "@/hooks/useOfflineMenu";
import { THEME_PRESETS, themeCssVars, type ThemePresetKey } from "@/lib/theme";
import { MenuItemCard } from "@/components/menu/MenuItemCard";
import { TablePinDialog } from "@/components/menu/TablePinDialog";
import { getTableSessionToken, saveTableSessionToken, clearTableSessionToken, isTablePinError } from "@/lib/tableSession";
import type { PendingOrder } from "@/lib/db";

export default function Menu() {
  const { slug } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const qrParam = params.get("qr");
  const orderType = params.get("type") === "takeaway" ? "takeaway" : "dine_in";

  const {
    business, menuItems: items, categories: cats,
    isLoading: loading, isOnline: isMenuOnline, isFromCache,
  } = useOfflineMenu(slug ?? "");
  const [showWatermark, setShowWatermark] = useState(false);
  const [qrCodeId, setQrCodeId] = useState<string | null>(null);
  const [tableNumber, setTableNumber] = useState<string | null>(null);
  // Set when this table already has a pending/preparing order — switches
  // the cart into "add to order" mode instead of "place order" so 2-3
  // people scanning the same QR can each contribute to one shared order.
  const [existingOrder, setExistingOrder] = useState<{ id: string; token_number: number } | null>(null);
  // Smart Table Security. tableAccess === null means "unknown" (no QR, or
  // the lookup failed e.g. offline): the UI then doesn't ask for a PIN and
  // leaves enforcement to the server, which always checks regardless.
  const [tableAccess, setTableAccess] = useState<{ pinRequired: boolean; sessionActive: boolean } | null>(null);
  const [tableToken, setTableToken] = useState<string | null>(null);
  const [pinDialogOpen, setPinDialogOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [selectedCat, setSelectedCat] = useState("all");
  const [cartOpen, setCartOpen] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [checkout, setCheckout] = useState({ name: "", phone: "", notes: "" });

  const cart = useCart();
  const { orders: myOrders } = useMyOrders(slug);
  const activeOrders = myOrders.filter((o) => ACTIVE_ORDER_STATUSES.has(o.status));
  const latestActive = activeOrders[0];

  // Non-critical branding detail — skip silently rather than block the
  // page if it fails (e.g. offline, no cached value for it).
  useEffect(() => {
    if (!business) return;
    supabase.rpc("get_business_watermark", { p_business_id: business.id })
      .then(({ data }) => setShowWatermark(!!data), () => {});
  }, [business]);

  // Resolve the table number server-side from the scanned QR code's id —
  // never trust a table number typed straight into the URL. An invalid,
  // inactive, or wrong-business qr id just means "no table" (browse/order
  // still works, e.g. for takeaway), it doesn't block the page.
  useEffect(() => {
    if (!business || !qrParam) { setQrCodeId(null); setTableNumber(null); return; }
    // Point lookup via RPC, not a raw table query — qr_codes has no public
    // SELECT policy, so this is the only way to resolve a single scanned
    // id without it also being possible to list every table's QR id.
    supabase
      .rpc("resolve_qr_code", { p_qr_id: qrParam })
      .maybeSingle()
      .then(({ data }) => {
        if (data && data.is_active && data.business_id === business.id) {
          setQrCodeId(data.id);
          setTableNumber(data.table_number);
        } else {
          setQrCodeId(null);
          setTableNumber(null);
          toast.error("That QR code isn't valid — please scan the code at your table.");
        }
      });
  }, [business, qrParam]);

  const refreshTableAccess = useCallback(async () => {
    if (!qrCodeId) { setTableAccess(null); setTableToken(null); return; }
    const stored = getTableSessionToken(qrCodeId);
    const { data, error } = await supabase
      .rpc("get_table_access", { p_qr_code_id: qrCodeId, p_table_session_token: stored ?? undefined })
      .maybeSingle();
    if (error || !data) {
      setTableAccess(null);
      setTableToken(stored);
      return;
    }
    setTableAccess({ pinRequired: data.pin_required, sessionActive: data.session_active });
    if (data.token_valid) {
      setTableToken(stored);
    } else {
      // Staff closed the table or issued a new PIN since this phone verified.
      if (stored) clearTableSessionToken(qrCodeId);
      setTableToken(null);
    }
  }, [qrCodeId]);

  useEffect(() => { refreshTableAccess(); }, [refreshTableAccess]);

  const needsPin = !!qrCodeId && !!tableAccess?.pinRequired && !tableToken;

  const handleTableVerified = (token: string, expiresAt: string) => {
    if (!qrCodeId) return;
    saveTableSessionToken(qrCodeId, token, expiresAt);
    setTableToken(token);
    setTableAccess((prev) => (prev ? { ...prev, sessionActive: true } : prev));
    setPinDialogOpen(false);
    toast.success("Table verified — you can order now.");
    if (useCart.getState().items.length > 0) setCartOpen(true);
  };

  // The cart sheet closes first so two modals never stack; it reopens
  // after a successful verification (above).
  const openPinDialog = useCallback(() => {
    setCartOpen(false);
    setPinDialogOpen(true);
  }, []);

  // Server said the token is missing/stale: forget it and ask again.
  const handlePinRejected = useCallback(() => {
    if (qrCodeId) clearTableSessionToken(qrCodeId);
    setTableToken(null);
    refreshTableAccess();
    openPinDialog();
  }, [qrCodeId, refreshTableAccess, openPinDialog]);

  // A second (or third) phone scanning the same QR should join the table's
  // existing order instead of being blocked by the one-order-per-table
  // rule — auto-detected, no extra tap needed. Only pending/preparing
  // orders are addable; once ready, the table shows as occupied via the
  // normal one-order-per-table check if someone tries to place a new one.
  const checkExistingOrder = useCallback(async () => {
    if (!qrCodeId) { setExistingOrder(null); return; }
    // With the table PIN on, the server only reveals the table's order to
    // a verified phone, so this re-runs once tableToken is set.
    const { data } = await supabase
      .rpc("get_active_order_for_table", { p_qr_code_id: qrCodeId, p_table_session_token: tableToken ?? undefined })
      .maybeSingle();
    if (data && (data.status === "pending" || data.status === "preparing")) {
      setExistingOrder({ id: data.id, token_number: data.token_number });
    } else {
      setExistingOrder(null);
    }
  }, [qrCodeId, tableToken]);

  useEffect(() => { checkExistingOrder(); }, [checkExistingOrder]);

  const { pendingOrder, isSyncing, queueOrder, cancelPendingOrder } = useOfflineOrderQueue(slug, {
    onSynced: (order) => {
      addOrderToHistory(slug!, { id: order.id, tokenNumber: order.token_number });
      toast.success(`Order #${order.token_number} sent to the kitchen!`);
      navigate(`/${slug}/order/${order.token_number}?id=${order.id}`);
    },
    onConflict: () => {
      checkExistingOrder();
      toast.info("Someone else already started an order for this table — add your items to it below.");
    },
    onExpired: () => {
      toast.error("Couldn't send your order — please check your connection and try again.");
    },
    onPinRejected: (order: PendingOrder) => {
      // Put the items back so the customer doesn't have to rebuild the cart.
      for (const it of order.items) {
        cart.addItem(order.businessId, { id: it.menuItemId, name: it.name, price: it.price });
        if (it.quantity > 1) cart.updateQuantity(it.menuItemId, it.quantity - 1);
      }
      toast.error("Your table PIN changed before the order could be sent — please enter the new PIN and order again.");
      handlePinRejected();
    },
  });

  const filtered = useMemo(() => items.filter((it) => {
    if (selectedCat !== "all" && it.category_id !== selectedCat) return false;
    if (search && !it.name.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  }), [items, selectedCat, search]);

  // Grouped by category (in the business's own display_order) so the page
  // has a real H1 restaurant name -> H2 category -> H3 item heading
  // hierarchy, instead of a flat list of item names with no structure.
  const grouped = useMemo(() => {
    const byCategory = new Map<string, { name: string; items: Item[] }>();
    for (const it of filtered) {
      const key = it.category_id ?? "uncategorized";
      if (!byCategory.has(key)) {
        const name = it.category_id ? cats.find((c) => c.id === it.category_id)?.name ?? "Menu" : "Menu";
        byCategory.set(key, { name, items: [] });
      }
      byCategory.get(key)!.items.push(it);
    }
    const ordered = cats.filter((c) => byCategory.has(c.id)).map((c) => byCategory.get(c.id)!);
    if (byCategory.has("uncategorized")) ordered.push(byCategory.get("uncategorized")!);
    return ordered;
  }, [filtered, cats]);

  const placeOrder = async () => {
    if (!business || cart.items.length === 0) return;
    if (pendingOrder) return toast.error("You already have an order waiting to send — cancel it first to start a new one.");
    const parsed = checkoutFormSchema.safeParse(checkout);
    if (!parsed.success) return toast.error(firstZodError(parsed));
    if (needsPin) { openPinDialog(); return; }
    setPlacing(true);
    try {
      // Prices/total are never sent from here — the create-order function
      // (and the compute_order_total DB trigger behind it) look up real
      // menu_items prices server-side and ignore anything else we'd claim.
      const { data, error } = await supabase.functions.invoke("create-order", {
        body: {
          business_slug: slug,
          customer_name: checkout.name,
          customer_phone: checkout.phone || undefined,
          items: cart.items.map((i) => ({ menu_item_id: i.id, quantity: i.quantity })),
          qr_code_id: qrCodeId || undefined,
          table_session_token: tableToken || undefined,
          order_type: orderType,
          notes: checkout.notes || undefined,
        },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      const order = data.data as { id: string; token_number: number };
      cart.clear();
      addOrderToHistory(slug!, { id: order.id, tokenNumber: order.token_number });
      toast.success(`Order #${order.token_number} placed!`);
      navigate(`/${slug}/order/${order.token_number}?id=${order.id}`);
    } catch (err) {
      // A real connectivity failure (request never reached the server) —
      // as opposed to the server responding with a business-rule rejection
      // (invalid item, rate limit, etc.) — is the only case worth queueing.
      // Retrying a business-rule rejection would just fail the same way
      // every time, so those still surface as a normal error toast.
      const isNetworkFailure = !navigator.onLine || (err instanceof Error && err.name === "FunctionsFetchError");
      const msg = err instanceof Error ? err.message : "Failed to place order";

      if (isNetworkFailure) {
        await queueOrder({
          businessId: business.id,
          businessSlug: slug!,
          qrCodeId,
          tableSessionToken: tableToken,
          customerName: checkout.name,
          customerPhone: checkout.phone || undefined,
          items: cart.items.map((i) => ({ menuItemId: i.id, name: i.name, price: i.price, quantity: i.quantity })),
          orderType,
          notes: checkout.notes || undefined,
        });
        cart.clear();
        setCartOpen(false);
        toast.info("You're offline — we'll send your order to the kitchen as soon as you're back online.");
        return;
      }

      // Race: another phone at this table created the order between us
      // loading the page and submitting ours. Recover into add-mode
      // instead of leaving the customer at a dead end.
      if (msg.toLowerCase().includes("already has an active order")) {
        await checkExistingOrder();
        toast.info("Someone else just started an order for this table — add your items to it below.");
      } else if (isTablePinError(msg)) {
        toast.error(msg);
        handlePinRejected();
      } else {
        toast.error(msg);
      }
    } finally { setPlacing(false); }
  };

  const addToOrder = async () => {
    if (!business || !existingOrder || cart.items.length === 0) return;
    if (pendingOrder) return toast.error("You already have an order waiting to send — cancel it first to start a new one.");
    const parsed = checkoutFormSchema.safeParse(checkout);
    if (!parsed.success) return toast.error(firstZodError(parsed));
    if (needsPin) { openPinDialog(); return; }
    setPlacing(true);
    try {
      const results = await Promise.allSettled(
        cart.items.map(async (it) => {
          const { data, error } = await supabase.functions.invoke("add-order-item", {
            body: {
              order_id: existingOrder.id,
              business_slug: slug,
              menu_item_id: it.id,
              quantity: it.quantity,
              added_by_name: checkout.name,
              notes: checkout.notes || undefined,
              table_session_token: tableToken || undefined,
            },
          });
          if (error) throw error;
          if (data?.error) throw new Error(data.error);
          return data.data as { item_name: string; item_quantity: number };
        }),
      );

      const pinRejected = results.some((r) => r.status === "rejected" && r.reason instanceof Error && isTablePinError(r.reason.message));
      if (pinRejected) {
        toast.error("Please enter the table PIN from staff to add to this order.");
        handlePinRejected();
        return;
      }

      let anySuccess = false;
      results.forEach((r, i) => {
        if (r.status === "fulfilled") {
          anySuccess = true;
          // Immediate per-item confirmation — independent of the next
          // order-status poll picking up the change.
          toast.success(`${r.value.item_quantity}× ${r.value.item_name} added to Order #${existingOrder.token_number}`);
        } else {
          toast.error(`Couldn't add ${cart.items[i].name}: ${r.reason instanceof Error ? r.reason.message : "failed"}`);
        }
      });

      if (anySuccess) {
        cart.clear();
        setCartOpen(false);
        navigate(`/${slug}/order/${existingOrder.token_number}?id=${existingOrder.id}`);
      }
    } finally { setPlacing(false); }
  };

  if (loading) return <div className="min-h-screen flex items-center justify-center"><Loader2 className="w-6 h-6 animate-spin" /></div>;
  if (!business) {
    // Distinguish "genuinely no such business" from "offline and nothing
    // cached yet for this one" (e.g. first-ever visit with no connectivity)
    // — the latter isn't a dead end, it resolves itself once reconnected.
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-2 text-center px-4">
        {isMenuOnline ? (
          <p>Business not found</p>
        ) : (
          <>
            <WifiOff className="w-6 h-6 text-muted-foreground" />
            <p className="font-medium">You're offline</p>
            <p className="text-sm text-muted-foreground max-w-xs">
              We don't have this menu saved yet — please reconnect and reload the page.
            </p>
          </>
        )}
      </div>
    );
  }

  const cartCount = cart.count();
  const cartTotal = cart.total();
  const preset = THEME_PRESETS[business.theme_preset as ThemePresetKey] ?? THEME_PRESETS.warm_classic;
  const needsFraunces = preset.headingFont.includes("Fraunces");

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Restaurant",
    name: business.name,
    servesCuisine: business.cuisine_type ?? undefined,
    address: business.address
      ? { "@type": "PostalAddress", streetAddress: business.address, addressLocality: business.city ?? undefined }
      : undefined,
    hasMenu: `${SITE_URL}/${business.slug}/menu`,
  };

  return (
    <>
      <SEO
        title={`${business.name} Menu — Order Online | QuickWaiterz`}
        description={`Order from ${business.name}${business.cuisine_type ? ` — ${business.cuisine_type} cuisine` : ""}${business.city ? ` in ${business.city}` : ""}. Browse the digital menu and place a contactless QR code order online.`}
        image={business.cover_image_url ?? undefined}
        type="restaurant"
        jsonLd={jsonLd}
      />
      {needsFraunces && (
        <Helmet>
          <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
          <link href="https://fonts.googleapis.com/css2?family=Fraunces:wght@600&display=swap" rel="stylesheet" />
        </Helmet>
      )}
      <div className="min-h-screen pb-32" style={{ ...themeCssVars(preset), background: "var(--theme-bg)" }}>
        {/* Header */}
        <div className="sticky top-0 z-30 backdrop-blur-xl border-b" style={{ background: "var(--theme-bg)", borderColor: "var(--theme-accent-light)" }}>
          {pendingOrder && (
            <div className="bg-muted text-foreground border-b">
              <div className="container mx-auto px-4 py-2 flex items-center justify-between gap-3 text-sm">
                <span className="font-medium inline-flex items-center gap-2">
                  {isSyncing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <WifiOff className="w-3.5 h-3.5" />}
                  Sending your order — we'll keep trying until you're back online.
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2"
                  onClick={() => { cancelPendingOrder(); toast.info("Order cancelled."); }}
                >
                  <X className="w-3.5 h-3.5 mr-1" /> Cancel
                </Button>
              </div>
            </div>
          )}
          {latestActive && (
            <div className="bg-accent text-accent-foreground">
              <div className="container mx-auto px-4 py-2 flex items-center justify-between gap-3 text-sm">
                <span className="font-medium">
                  Order #{latestActive.tokenNumber} · {ORDER_STATUS_LABEL[latestActive.status] ?? latestActive.status}
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-accent-foreground hover:bg-accent-foreground/10"
                  onClick={() => navigate(`/${slug}/order/${latestActive.tokenNumber}?id=${latestActive.id}`)}
                >
                  View status
                </Button>
              </div>
            </div>
          )}
          {needsPin && (
            <div className="bg-primary text-primary-foreground">
              <div className="container mx-auto px-4 py-2 flex items-center justify-between gap-3 text-sm">
                <span className="font-medium inline-flex items-center gap-2">
                  <Lock className="w-3.5 h-3.5" />
                  {tableAccess?.sessionActive ? "Enter your table PIN to order" : "Ask staff to activate your table to order"}
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-primary-foreground hover:bg-primary-foreground/10"
                  onClick={openPinDialog}
                >
                  {tableAccess?.sessionActive ? "Enter PIN" : "Details"}
                </Button>
              </div>
            </div>
          )}
          <div className="container mx-auto px-4 h-16 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Button size="icon" variant="ghost" style={{ color: "var(--theme-text)" }} onClick={() => navigate(`/${slug}`)}><ArrowLeft className="w-5 h-5" /></Button>
              <div>
                <h1
                  className="text-lg leading-tight"
                  style={{ fontFamily: "var(--theme-font-heading)", fontWeight: "var(--theme-heading-weight)", color: "var(--theme-text)" }}
                >
                  {business.name}
                </h1>
                <p className="text-xs" style={{ color: "var(--theme-text-muted)", fontFamily: "var(--theme-font-body)" }}>
                  {orderType === "dine_in" ? `Table ${tableNumber ?? "—"}` : "Takeaway"}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {myOrders.length > 0 && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button size="icon" variant="outline" className="relative" style={{ color: "var(--theme-text)", borderColor: "var(--theme-accent-light)", background: "var(--theme-card-bg)" }}>
                      <ClipboardList className="w-5 h-5" />
                      {activeOrders.length > 0 && (
                        <Badge className="absolute -top-2 -right-2 bg-accent text-accent-foreground h-5 w-5 p-0 flex items-center justify-center text-xs">
                          {activeOrders.length}
                        </Badge>
                      )}
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-72">
                    <div className="px-3 py-2 border-b"><h3 className="font-semibold text-sm">Your Orders</h3></div>
                    <div className="max-h-80 overflow-y-auto">
                      {myOrders.map((o) => (
                        <DropdownMenuItem
                          key={o.id}
                          className="px-3 py-2.5 cursor-pointer flex-col items-start gap-0.5"
                          onClick={() => navigate(`/${slug}/order/${o.tokenNumber}?id=${o.id}`)}
                        >
                          <div className="flex items-center justify-between w-full">
                            <span className="font-medium text-sm">Order #{o.tokenNumber}</span>
                            <span className="text-xs text-muted-foreground">{format(new Date(o.placedAt), "MMM d, h:mm a")}</span>
                          </div>
                          <span className={cn("text-xs", ACTIVE_ORDER_STATUSES.has(o.status) ? "text-accent font-medium" : "text-muted-foreground")}>
                            {ORDER_STATUS_LABEL[o.status] ?? o.status}
                          </span>
                        </DropdownMenuItem>
                      ))}
                    </div>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            <Sheet open={cartOpen} onOpenChange={setCartOpen}>
              <SheetTrigger asChild>
                <Button size="icon" variant="outline" className="relative" style={{ color: "var(--theme-text)", borderColor: "var(--theme-accent-light)", background: "var(--theme-card-bg)" }}>
                  <ShoppingCart className="w-5 h-5" />
                  {cartCount > 0 && <Badge className="absolute -top-2 -right-2 bg-accent text-accent-foreground h-5 w-5 p-0 flex items-center justify-center text-xs">{cartCount}</Badge>}
                </Button>
              </SheetTrigger>
              <SheetContent className="w-full sm:max-w-md flex flex-col">
                <SheetHeader><SheetTitle className="font-display">Your Order</SheetTitle></SheetHeader>
                {pendingOrder && (
                  <div className="bg-muted border rounded-lg px-3 py-2 text-xs text-foreground">
                    You have an order still waiting to send — cancel it (banner above) before starting a new one.
                  </div>
                )}
                {existingOrder && (
                  <div className="bg-accent/10 border border-accent/30 rounded-lg px-3 py-2 text-xs text-foreground">
                    This table already has an active order <strong>#{existingOrder.token_number}</strong> — your items will be added to it.
                  </div>
                )}
                <div className="flex-1 overflow-auto py-4 space-y-3">
                  {cart.items.length === 0 && <p className="text-center text-muted-foreground py-12">Cart is empty</p>}
                  {cart.items.map((it) => (
                    <div key={it.id} className="flex gap-3 p-3 rounded-xl border">
                      <div className="flex-1">
                        <div className="font-medium text-sm">{it.name}</div>
                        <div className="text-xs text-muted-foreground mb-2">PKR {it.price}</div>
                        <div className="flex items-center gap-1">
                          <Button size="icon" variant="outline" className="h-7 w-7" onClick={() => cart.updateQuantity(it.id, -1)}><Minus className="w-3 h-3" /></Button>
                          <span className="w-8 text-center text-sm font-mono">{it.quantity}</span>
                          <Button size="icon" variant="outline" className="h-7 w-7" onClick={() => cart.updateQuantity(it.id, 1)}><Plus className="w-3 h-3" /></Button>
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="font-mono font-semibold">PKR {it.price * it.quantity}</div>
                        <Button size="icon" variant="ghost" className="h-7 w-7 mt-1" onClick={() => cart.removeItem(it.id)}><Trash2 className="w-3 h-3 text-destructive" /></Button>
                      </div>
                    </div>
                  ))}
                </div>
                {cart.items.length > 0 && (
                  <div className="border-t pt-4 space-y-3">
                    <Input placeholder="Your name *" value={checkout.name} onChange={(e) => setCheckout({ ...checkout, name: e.target.value })} />
                    <Input placeholder="Phone (optional)" value={checkout.phone} onChange={(e) => setCheckout({ ...checkout, phone: e.target.value })} />
                    <Textarea rows={2} placeholder="Special requests" value={checkout.notes} onChange={(e) => setCheckout({ ...checkout, notes: e.target.value })} />
                    <div className="flex justify-between text-lg font-semibold py-2">
                      <span>Total</span><span className="font-mono">PKR {cartTotal.toLocaleString()}</span>
                    </div>
                    <Button onClick={needsPin ? openPinDialog : existingOrder ? addToOrder : placeOrder} disabled={placing || !!pendingOrder} size="lg" className="w-full bg-secondary hover:bg-secondary-hover text-secondary-foreground">
                      {placing ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : needsPin ? (
                        <><Lock className="mr-2 w-4 h-4" /> Enter table PIN to order</>
                      ) : existingOrder ? (
                        <>Add to Order #{existingOrder.token_number} <Check className="ml-2 w-4 h-4" /></>
                      ) : (
                        <>Place Order <Check className="ml-2 w-4 h-4" /></>
                      )}
                    </Button>
                  </div>
                )}
              </SheetContent>
            </Sheet>
            </div>
          </div>
          {/* Search */}
          <div className="container mx-auto px-4 pb-3">
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input className="pl-9" placeholder="Search menu..." value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
          </div>
          {/* Categories */}
          <div className="container mx-auto px-4 pb-3 overflow-x-auto">
            <div className="flex gap-2 min-w-max">
              <Button
                size="sm"
                variant="outline"
                style={{
                  fontFamily: "var(--theme-font-body)",
                  borderRadius: "var(--theme-button-radius)",
                  background: selectedCat === "all" ? "var(--theme-accent)" : "transparent",
                  color: selectedCat === "all" ? "var(--theme-on-accent)" : "var(--theme-text)",
                  borderColor: "var(--theme-accent-light)",
                }}
                onClick={() => setSelectedCat("all")}
              >
                All
              </Button>
              {cats.map((c) => (
                <Button
                  key={c.id}
                  size="sm"
                  variant="outline"
                  style={{
                    fontFamily: "var(--theme-font-body)",
                    borderRadius: "var(--theme-button-radius)",
                    background: selectedCat === c.id ? "var(--theme-accent)" : "transparent",
                    color: selectedCat === c.id ? "var(--theme-on-accent)" : "var(--theme-text)",
                    borderColor: "var(--theme-accent-light)",
                  }}
                  onClick={() => setSelectedCat(c.id)}
                >
                  {c.name}
                </Button>
              ))}
            </div>
          </div>
        </div>

        {/* Items */}
        <div className="container mx-auto px-4 py-6">
          <div className="space-y-8">
            {grouped.map((g) => (
              <section key={g.name}>
                <h2
                  className="text-xl mb-4"
                  style={{ fontFamily: "var(--theme-font-heading)", fontWeight: "var(--theme-heading-weight)", color: "var(--theme-text)" }}
                >
                  {g.name}
                </h2>
                <div className="space-y-2.5">
                  {g.items.map((it) => {
                    const inCart = cart.items.find((c) => c.id === it.id);
                    return (
                      <motion.div key={it.id} layout initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                        <MenuItemCard
                          item={it}
                          categoryName={g.name}
                          quantityInCart={inCart?.quantity ?? 0}
                          buttonStyle={preset.button.style}
                          onAdd={() => cart.addItem(business.id, { id: it.id, name: it.name, price: Number(it.price), image_url: it.image_url })}
                          onIncrement={() => cart.updateQuantity(it.id, 1)}
                          onDecrement={() => cart.updateQuantity(it.id, -1)}
                        />
                      </motion.div>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
          {filtered.length === 0 && (
            <div className="text-center py-20 text-muted-foreground">
              <UtensilsCrossed className="w-12 h-12 mx-auto mb-3 opacity-40" />
              <p>No items found</p>
            </div>
          )}
          {showWatermark && (
            <div className="text-center py-6">
              <span className="inline-block text-xs text-muted-foreground bg-muted px-3 py-1.5 rounded-full">
                Powered by QuickWaiterz
              </span>
            </div>
          )}
        </div>

        {/* Floating cart button */}
        <AnimatePresence>
          {cartCount > 0 && !cartOpen && (
            <motion.div initial={{ y: 100 }} animate={{ y: 0 }} exit={{ y: 100 }} className="fixed bottom-4 left-4 right-4 z-40">
              <Button onClick={() => setCartOpen(true)} size="lg" className="w-full max-w-md mx-auto flex bg-secondary hover:bg-secondary-hover text-secondary-foreground h-14 shadow-warm">
                <ShoppingCart className="w-5 h-5 mr-2" />
                View Cart ({cartCount}) · PKR {cartTotal.toLocaleString()}
              </Button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      {qrCodeId && (
        <TablePinDialog
          open={pinDialogOpen}
          onOpenChange={setPinDialogOpen}
          qrCodeId={qrCodeId}
          tableNumber={tableNumber}
          sessionActive={!!tableAccess?.sessionActive}
          onVerified={handleTableVerified}
          onRecheck={refreshTableAccess}
        />
      )}
    </>
  );
}
