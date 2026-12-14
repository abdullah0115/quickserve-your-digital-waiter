import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion, useInView, useReducedMotion } from "framer-motion";
import { Helmet } from "react-helmet-async";
import { QRCodeSVG } from "qrcode.react";
import {
  ArrowLeft, Banknote, BadgeCheck, BarChart3, Bell, Check, CheckCircle, ChefHat, Clock, Copy, Hourglass, ImageUp,
  LayoutDashboard, ListOrdered, Minus, Pause, Play, Plus, QrCode, ReceiptText, Search, Settings,
  ShoppingCart, Signal, Smartphone, UtensilsCrossed, Wallet, Wifi,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { SITE_URL } from "@/lib/site";
import { THEME_PRESETS, themeCssVars } from "@/lib/theme";
import heroImgWebp from "@/assets/hero-cafe.webp";

/*
 * Landing-page walkthrough of one order, table to kitchen to paid.
 *
 * Everything here is a static replica of the real screens (Menu.tsx,
 * OrderStatus.tsx + CustomerBillCard, the dashboard's Live Orders KDS),
 * drawn at their real pixel sizes and scaled down, so the demo matches
 * what a restaurant actually gets. No network calls, no real data.
 *
 * One timeline (PHASES) drives both devices; every visual state is
 * derived from the current phase index, so jumping to any step is just
 * setting that index.
 */

const PHASES = [
  { key: "aim", ms: 1500 },
  { key: "detected", ms: 1300 },
  { key: "menu", ms: 1200 },
  { key: "tapCapp", ms: 900 },
  { key: "scroll", ms: 900 },
  { key: "tapBurger", ms: 900 },
  { key: "tapCartBar", ms: 900 },
  { key: "cart", ms: 1500 },
  { key: "tapPlace", ms: 800 },
  { key: "send", ms: 1100 },
  { key: "kdsNew", ms: 1500 },
  { key: "tapStart", ms: 850 },
  { key: "preparing", ms: 1400 },
  { key: "tapReady", ms: 850 },
  { key: "ready", ms: 2300 },
  { key: "tapServed", ms: 850 },
  { key: "bill", ms: 2200 },
  { key: "tapOnline", ms: 800 },
  { key: "online", ms: 1300 },
  { key: "tapChoose", ms: 750 },
  { key: "attach", ms: 1000 },
  { key: "tapSend", ms: 800 },
  { key: "claimed", ms: 1700 },
  { key: "tapReceived", ms: 850 },
  { key: "paid", ms: 2800 },
] as const;
type PhaseKey = (typeof PHASES)[number]["key"];
const at = (k: PhaseKey) => PHASES.findIndex((p) => p.key === k);

const STEPS: { from: PhaseKey; title: string; body: string }[] = [
  { from: "aim", title: "Scan the table QR", body: "No app, no sign-up. The phone camera opens your menu, already tied to the right table." },
  { from: "menu", title: "Pick from a photo menu", body: "Your items, prices and pictures. Change anything from your phone and it's live in seconds." },
  { from: "cart", title: "Place the order", body: "A name and one tap. The order goes straight to the kitchen, no waiter in between." },
  { from: "kdsNew", title: "Kitchen sees it instantly", body: "A live order screen on any tablet or laptop. One tap moves an order along." },
  { from: "ready", title: "Customer gets a ready alert", body: "Their phone updates by itself the moment it's ready. No shouting names." },
  { from: "bill", title: "Bill and pay from the phone", body: "Their phone pings when the bill is ready. Cash to the waiter, or pay online and send the screenshot. Staff check it, then confirm with one tap." },
];
const stepOf = (p: number) => {
  let s = 0;
  STEPS.forEach((st, i) => { if (p >= at(st.from)) s = i; });
  return s;
};

const img = (id: string) => `https://images.unsplash.com/${id}?w=240&h=280&fit=crop&q=70&auto=format`;
const ITEMS = {
  capp: { name: "Cappuccino", desc: "Double-shot espresso with velvety steamed milk and a thick layer of foam.", price: 650, img: img("photo-1572442388796-11668a67e53d") },
  latte: { name: "Spanish Latte", desc: "Our signature: espresso, silky milk and a touch of sweetened condensed milk.", price: 750, img: img("photo-1541167760496-1628856ab772") },
  burger: { name: "Melbrew Smash Burger", desc: "Double smashed beef patties, cheddar, pickles and house sauce in a brioche bun.", price: 1150, img: img("photo-1568901346375-23c9450c58cd") },
  fries: { name: "Parmesan Herb Fries", desc: "Crispy fries tossed in parmesan, parsley and garlic salt.", price: 590, img: img("photo-1573080496219-bb080dd4f877") },
};
const TOTAL = ITEMS.capp.price + ITEMS.burger.price;
const pkr = (n: number) => `PKR ${n.toLocaleString("en-US")}`;
const EASE = [0.16, 1, 0.3, 1] as const;

// Phone screens are laid out at a real 390×844 phone and scaled into the frame.
const PHONE_PAD = 8;
const KDS_FULL = { w: 980, h: 680 };
const KDS_COMPACT = { w: 480, h: 340 };
// Desktop stage, drawn at this size then scaled to fit the screen: phone on the left, kitchen overlapping to the right.
const STAGE = { w: 1152, h: 700 };
const HEADER_H = 64; // MarketingShell's sticky header (h-16)

/** A finger tap: lands, presses, lifts. Parent must be `relative`. */
function Tap({ on }: { on: boolean }) {
  return (
    <AnimatePresence>
      {on && (
        <motion.span
          aria-hidden
          className="pointer-events-none absolute left-1/2 top-1/2 z-20 -ml-6 -mt-6 h-12 w-12 rounded-full border-[3px] border-white bg-[oklch(0.22_0.025_50/0.35)] shadow-[0_6px_18px_-4px_oklch(0.2_0.04_50/0.5)]"
          initial={{ opacity: 0, scale: 1.7 }}
          animate={{ opacity: [0, 1, 1, 0], scale: [1.7, 1, 0.82, 1.05] }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.75, times: [0, 0.35, 0.6, 1], ease: "easeOut", delay: 0.1 }}
        />
      )}
    </AnimatePresence>
  );
}

function useElementHeight<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setHeight(el.offsetHeight);
    const ro = new ResizeObserver(() => setHeight(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, height] as const;
}

function useElementWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // offsetWidth, not getBoundingClientRect: the desktop stage is CSS-scaled and this needs the unscaled width.
    setWidth(el.offsetWidth);
    const ro = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

/* ------------------------------------------------------------------ */
/* Phone                                                               */
/* ------------------------------------------------------------------ */

function StatusBar({ dark = false, className }: { dark?: boolean; className?: string }) {
  return (
    <div className={cn("relative z-30 flex h-[50px] shrink-0 items-end justify-between px-8 pb-1.5 text-[15px] font-semibold", dark ? "text-white" : "text-[#2B2118]", className)}>
      <span>7:42</span>
      <span className="flex items-center gap-1.5"><Signal className="h-4 w-4" /><Wifi className="h-4 w-4" /><span className="ml-0.5 inline-block h-[13px] w-[25px] rounded-[4px] border-2 border-current p-[1.5px]"><span className="block h-full w-3/4 rounded-[1.5px] bg-current" /></span></span>
    </div>
  );
}

function ScanScreen({ p, reduced }: { p: number; reduced: boolean }) {
  const found = p >= at("detected");
  return (
    <div className="absolute inset-0 flex flex-col overflow-hidden bg-black">
      <img src={heroImgWebp} alt="" className="absolute inset-0 h-full w-full scale-125 object-cover blur-[3px] brightness-[0.55]" />
      <StatusBar dark />
      <div className="relative flex flex-1 flex-col items-center justify-center">
        {/* table tent */}
        <div className="flex w-[210px] flex-col items-center rounded-2xl bg-[#FBF6EE] px-5 pb-5 pt-4 shadow-[0_20px_40px_-12px_rgb(0_0_0/0.6)]" style={{ transform: "perspective(700px) rotateX(9deg)" }}>
          <div className="text-[22px] text-[#2B2118]" style={{ fontFamily: "var(--theme-font-heading)", fontWeight: 600 }}>Melbrew</div>
          <div className="mb-3 text-[13px] font-medium text-[#7A6A58]">Table 4</div>
          <div className="rounded-xl bg-white p-2.5"><QRCodeSVG value={SITE_URL} size={130} fgColor="#2B2118" level="M" /></div>
          <div className="mt-3 text-[13px] font-semibold tracking-wide text-[#8A5A3B]">SCAN TO ORDER</div>
        </div>
        {/* viewfinder */}
        <motion.div
          className="pointer-events-none absolute left-1/2 top-1/2 h-[200px] w-[200px] -translate-x-1/2"
          style={{ marginTop: -62 }}
          animate={{ scale: found ? 0.86 : 1 }}
          transition={{ duration: 0.45, ease: EASE }}
        >
          {(["left-0 top-0 border-l-4 border-t-4 rounded-tl-2xl", "right-0 top-0 border-r-4 border-t-4 rounded-tr-2xl", "left-0 bottom-0 border-l-4 border-b-4 rounded-bl-2xl", "right-0 bottom-0 border-r-4 border-b-4 rounded-br-2xl"] as const).map((c) => (
            <span key={c} className={cn("absolute h-10 w-10 transition-colors duration-300", c, found ? "border-[#4ADE80]" : "border-white")} />
          ))}
          {!found && !reduced && (
            <motion.span
              className="absolute inset-x-3 h-0.5 rounded-full bg-[#F5D9A8] shadow-[0_0_14px_3px_rgb(245_217_168/0.7)]"
              initial={{ top: "8%" }}
              animate={{ top: ["8%", "92%", "8%"] }}
              transition={{ duration: 1.6, ease: "easeInOut", repeat: Infinity }}
            />
          )}
        </motion.div>
      </div>
      {/* camera's link chip */}
      <div className="relative h-[120px]">
        <AnimatePresence>
          {found && (
            <motion.div
              initial={reduced ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.4, ease: EASE }}
              className="absolute inset-x-6 top-2 flex items-center gap-3 rounded-2xl bg-white/90 px-4 py-3 text-[#2B2118] shadow-xl backdrop-blur-md"
            >
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#8A5A3B] text-white"><UtensilsCrossed className="h-4 w-4" /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-semibold">Open Melbrew menu</span>
                <span className="block truncate text-[12px] text-[#7A6A58]">quickwaiterz.com/mellbrew</span>
              </span>
            </motion.div>
          )}
        </AnimatePresence>
        <div className="absolute bottom-7 left-1/2 h-[62px] w-[62px] -translate-x-1/2 rounded-full border-4 border-white/90" />
      </div>
    </div>
  );
}

function MenuCard({ item, qty, tap }: { item: (typeof ITEMS)[keyof typeof ITEMS]; qty: number; tap: boolean }) {
  return (
    <div className="flex items-start gap-4 p-4" style={{ background: "var(--theme-card-bg)", borderRadius: "var(--theme-radius)", color: "var(--theme-text)" }}>
      <div className="h-24 w-20 shrink-0 overflow-hidden" style={{ borderRadius: "calc(var(--theme-radius) * 0.65)", background: "var(--theme-accent-light)" }}>
        <img src={item.img} alt="" loading="lazy" className="h-full w-full object-cover" />
      </div>
      <div className="min-w-0 flex-1">
        <h3 className="text-[16px] leading-snug" style={{ fontFamily: "var(--theme-font-heading)", fontWeight: 600 }}>{item.name}</h3>
        <p className="mt-1 line-clamp-2 text-sm" style={{ color: "var(--theme-text-muted)" }}>{item.desc}</p>
        <div className="mt-2.5 flex items-center justify-between gap-2">
          <span className="text-sm font-semibold" style={{ color: "var(--theme-accent)" }}>{pkr(item.price)}</span>
          {qty > 0 ? (
            <div className="flex items-center gap-1.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-full border" style={{ borderColor: "var(--theme-accent)", color: "var(--theme-accent)" }}><Minus className="h-3 w-3" /></span>
              <span className="w-5 text-center text-sm">{qty}</span>
              <span className="flex h-9 w-9 items-center justify-center rounded-full border" style={{ borderColor: "var(--theme-accent)", color: "var(--theme-accent)" }}><Plus className="h-3 w-3" /></span>
            </div>
          ) : (
            <span className="relative flex min-h-10 items-center gap-1 px-3 text-sm font-medium" style={{ borderRadius: "var(--theme-button-radius)", background: "var(--theme-accent)", color: "var(--theme-on-accent)" }}>
              <Plus className="h-3.5 w-3.5" /> Add
              <Tap on={tap} />
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

function MenuScreen({ p, reduced, placeRef }: { p: number; reduced: boolean; placeRef: React.RefObject<HTMLSpanElement> }) {
  const capp = p >= at("scroll") ? 1 : 0;
  const burger = p >= at("tapCartBar") ? 1 : 0;
  const count = capp + burger;
  const total = capp * ITEMS.capp.price + burger * ITEMS.burger.price;
  const cartOpen = p >= at("cart");
  return (
    <div className="absolute inset-0 flex flex-col overflow-hidden" style={{ background: "var(--theme-bg)", fontFamily: "var(--theme-font-body)", color: "var(--theme-text)" }}>
      <StatusBar />
      <div className="relative z-10 shrink-0 border-b px-4 pb-3" style={{ background: "var(--theme-bg)", borderColor: "var(--theme-accent-light)" }}>
        <div className="flex items-center gap-3 py-2">
          <ArrowLeft className="h-5 w-5" />
          <div className="flex-1">
            <div className="text-[20px] leading-tight" style={{ fontFamily: "var(--theme-font-heading)", fontWeight: 600 }}>Melbrew</div>
            <div className="text-xs" style={{ color: "var(--theme-text-muted)" }}>Table 4</div>
          </div>
          <span className="relative flex h-10 w-10 items-center justify-center rounded-xl border bg-white">
            <ShoppingCart className="h-[18px] w-[18px]" />
            <AnimatePresence>
              {count > 0 && (
                <motion.span key={count} initial={{ scale: 0.4 }} animate={{ scale: 1 }} transition={{ type: "spring", stiffness: 500, damping: 18 }} className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#F5A623] px-1 text-[11px] font-bold text-[#2B2118]">{count}</motion.span>
              )}
            </AnimatePresence>
          </span>
        </div>
        <div className="mt-1 flex h-11 items-center gap-2 rounded-xl border bg-white/60 px-3 text-[15px]" style={{ color: "var(--theme-text-muted)" }}>
          <Search className="h-4 w-4" /> Search menu...
        </div>
        <div className="mt-3 flex gap-2 overflow-hidden text-sm font-medium">
          {["All", "Hot Coffee", "Iced & Blended", "Bites"].map((c, i) => (
            <span key={c} className="shrink-0 whitespace-nowrap rounded-full border px-4 py-1.5" style={i === 0 ? { background: "var(--theme-accent)", color: "var(--theme-on-accent)", borderColor: "var(--theme-accent)" } : { background: "white", borderColor: "var(--theme-accent-light)" }}>{c}</span>
          ))}
        </div>
      </div>
      <div className="relative flex-1 overflow-hidden">
        <motion.div
          className="space-y-3 px-4 pt-5"
          animate={{ y: p >= at("scroll") ? -232 : 0 }}
          transition={reduced ? { duration: 0 } : { duration: 0.7, ease: EASE, delay: 0.15 }}
        >
          <h2 className="text-[22px]" style={{ fontFamily: "var(--theme-font-heading)", fontWeight: 600 }}>Hot Coffee</h2>
          <MenuCard item={ITEMS.capp} qty={capp} tap={p === at("tapCapp")} />
          <MenuCard item={ITEMS.latte} qty={0} tap={false} />
          <h2 className="pt-3 text-[22px]" style={{ fontFamily: "var(--theme-font-heading)", fontWeight: 600 }}>Bites</h2>
          <MenuCard item={ITEMS.burger} qty={burger} tap={p === at("tapBurger")} />
          <MenuCard item={ITEMS.fries} qty={0} tap={false} />
        </motion.div>
      </div>
      {/* floating cart button */}
      <AnimatePresence>
        {count > 0 && !cartOpen && (
          <motion.div initial={{ y: 100 }} animate={{ y: 0 }} exit={{ y: 100 }} transition={{ duration: 0.35, ease: EASE }} className="absolute inset-x-4 bottom-6 z-20">
            <span className="relative flex h-14 w-full items-center justify-center rounded-[0.875rem] bg-secondary text-[15px] font-medium text-secondary-foreground shadow-warm">
              <ShoppingCart className="mr-2 h-5 w-5" /> View Cart ({count}) · {pkr(total)}
              <Tap on={p === at("tapCartBar")} />
            </span>
          </motion.div>
        )}
      </AnimatePresence>
      {/* cart sheet */}
      <AnimatePresence>
        {cartOpen && (
          <>
            <motion.div key="dim" className="absolute inset-0 z-30 bg-black/70" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
            <motion.div
              key="sheet"
              className="absolute inset-y-0 right-0 z-40 flex w-full flex-col bg-background px-6 pb-8 pt-[62px] font-sans text-foreground"
              initial={reduced ? { opacity: 0 } : { x: "100%" }}
              animate={reduced ? { opacity: 1 } : { x: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.45, ease: EASE }}
            >
              <h3 className="font-display text-lg font-semibold">Your Order</h3>
              <div className="flex-1 space-y-3 py-4">
                {[ITEMS.capp, ITEMS.burger].map((it) => (
                  <div key={it.name} className="flex gap-3 rounded-xl border p-3">
                    <div className="flex-1">
                      <div className="text-sm font-medium">{it.name}</div>
                      <div className="mb-2 text-xs text-muted-foreground">PKR {it.price}</div>
                      <div className="flex items-center gap-1">
                        <span className="flex h-7 w-7 items-center justify-center rounded-md border"><Minus className="h-3 w-3" /></span>
                        <span className="w-8 text-center font-mono text-sm">1</span>
                        <span className="flex h-7 w-7 items-center justify-center rounded-md border"><Plus className="h-3 w-3" /></span>
                      </div>
                    </div>
                    <div className="font-mono font-semibold">PKR {it.price}</div>
                  </div>
                ))}
              </div>
              <div className="space-y-3 border-t pt-4">
                <div className="flex h-10 items-center rounded-md border px-3 text-sm">
                  <motion.span
                    className="inline-block overflow-hidden whitespace-nowrap"
                    initial={{ clipPath: "inset(0 100% 0 0)" }}
                    animate={{ clipPath: "inset(0 0% 0 0)" }}
                    transition={reduced ? { duration: 0 } : { duration: 0.6, delay: 0.5, ease: "linear" }}
                  >Ali</motion.span>
                </div>
                <div className="flex h-10 items-center rounded-md border px-3 text-sm text-muted-foreground">Phone (optional)</div>
                <div className="flex justify-between py-2 text-lg font-semibold"><span>Total</span><span className="font-mono">{pkr(TOTAL)}</span></div>
                <span ref={placeRef} className="relative flex h-11 w-full items-center justify-center rounded-md bg-secondary text-sm font-medium text-secondary-foreground">
                  {p >= at("send") ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" /> : <>Place Order <Check className="ml-2 h-4 w-4" /></>}
                  <Tap on={p === at("tapPlace")} />
                </span>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}

function StatusScreen({ p, reduced }: { p: number; reduced: boolean }) {
  const statusIdx = p >= at("ready") ? 2 : p >= at("preparing") ? 1 : 0;
  const statusText = ["Confirmed", "Being Prepared", "Ready!"][statusIdx];
  const steps = [
    { icon: Clock, label: "Order Received" },
    { icon: ChefHat, label: "Being Prepared" },
    { icon: CheckCircle, label: "Ready for Pickup" },
  ];
  const showBill = p >= at("bill");
  const online = p >= at("online");
  const attached = p >= at("attach");
  const claimed = p >= at("claimed");
  const paid = p >= at("paid");
  const contentRef = useRef<HTMLDivElement>(null);
  const [billScroll, setBillScroll] = useState(0);
  // Scroll just far enough that the bill card ends near the bottom of the screen.
  // Re-measured as the bill card changes height (pay options give way to a short status line).
  useLayoutEffect(() => { setBillScroll(Math.max(0, (contentRef.current?.offsetHeight ?? 0) - (844 - 50) + 28)); }, [online, claimed, paid]);
  const banner = p === at("ready") ? "ready" : p === at("bill") ? "bill" : null;

  return (
    <div className="absolute inset-0 overflow-hidden bg-gradient-hero font-sans text-foreground">
      <div className="pattern-warm absolute inset-0" />
      <StatusBar className="bg-[#FBF4EA]" />
      <motion.div
        ref={contentRef}
        className="relative px-4 pt-3 pb-4"
        animate={{ y: showBill ? -billScroll : 0 }}
        transition={reduced ? { duration: 0 } : { duration: 0.9, ease: EASE }}
      >
        <div className="rounded-xl border border-border/60 bg-card p-6 shadow-warm">
          <div className="mb-6 text-center">
            <div className="mb-3 inline-flex h-24 w-24 items-center justify-center rounded-full bg-gradient-warm shadow-warm">
              <span className="font-mono text-4xl font-bold text-accent-foreground">#12</span>
            </div>
            <AnimatePresence mode="wait" initial={false}>
              <motion.h1 key={statusText} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.25 }} className="font-display text-[26px] font-bold leading-tight">
                Your order is {statusText}
              </motion.h1>
            </AnimatePresence>
            <p className="text-sm text-muted-foreground">Melbrew · 7:43 PM</p>
          </div>
          <div className="mb-6 space-y-4">
            {steps.map((s, i) => {
              const active = statusIdx >= i;
              const current = statusIdx === i;
              return (
                <div key={s.label} className="flex items-center gap-4">
                  <div className={cn("flex h-11 w-11 items-center justify-center rounded-full transition-all duration-500", active ? "bg-gradient-sage shadow-soft" : "bg-muted", current && "ring-4 ring-secondary/30")}>
                    <s.icon className={cn("h-5 w-5", active ? "text-secondary-foreground" : "text-muted-foreground")} />
                  </div>
                  <p className={cn("flex-1 font-semibold", active ? "text-foreground" : "text-muted-foreground")}>{s.label}</p>
                  {active && <CheckCircle className="h-5 w-5 text-secondary" />}
                </div>
              );
            })}
          </div>
          <div className="border-t pt-4">
            <h3 className="mb-2 font-semibold">Order Details</h3>
            {[ITEMS.capp, ITEMS.burger].map((it) => (
              <div key={it.name} className="flex justify-between text-sm"><span className="text-muted-foreground">1× {it.name}</span><span className="font-mono">{pkr(it.price)}</span></div>
            ))}
          </div>
          <div className="mt-5 rounded-2xl border bg-muted/30 p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 font-semibold"><ReceiptText className="h-4 w-4" /> Your bill</h3>
              {paid && (
                <motion.span initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 420, damping: 20 }} className="inline-flex items-center gap-1 rounded-full bg-status-ready/15 px-2.5 py-0.5 text-xs font-semibold text-status-ready">
                  <BadgeCheck className="h-3.5 w-3.5" /> Paid
                </motion.span>
              )}
            </div>
            <div className="space-y-1 text-sm">
              <div className="flex justify-between"><span className="text-muted-foreground">Subtotal</span><span className="font-mono">{pkr(TOTAL)}</span></div>
              <div className="flex justify-between border-t pt-2 text-base font-bold"><span>Total to pay</span><span className="font-mono">{pkr(TOTAL)}</span></div>
            </div>
            {paid ? (
              <p className="mt-4 flex items-center gap-2 rounded-xl border border-status-ready/30 bg-status-ready/10 p-3 text-sm"><BadgeCheck className="h-4 w-4 shrink-0 text-status-ready" /> Payment confirmed. Thank you!</p>
            ) : claimed ? (
              <p className="mt-4 flex items-start gap-2 rounded-xl border border-accent/40 bg-accent/10 p-3 text-sm"><Hourglass className="mt-0.5 h-4 w-4 shrink-0" /> Screenshot sent. The restaurant is checking their account, then your bill will show as paid.</p>
            ) : online ? (
              <div className="mt-5 border-t pt-4">
                <span className="mb-3 inline-flex items-center gap-1 text-xs text-muted-foreground"><ArrowLeft className="h-3.5 w-3.5" /> Other ways to pay</span>
                <h4 className="mb-1 flex items-center gap-2 font-semibold"><Wallet className="h-4 w-4" /> 1. Send the payment</h4>
                <p className="mb-3 text-xs text-muted-foreground">Send <strong className="text-foreground">{pkr(TOTAL)}</strong> to this account from your banking, Easypaisa or JazzCash app.</p>
                <div className="flex items-center gap-3 rounded-xl border bg-card p-3">
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Easypaisa</div>
                    <div className="font-mono text-base font-semibold">0300 1234567</div>
                    <div className="text-xs text-muted-foreground">Melbrew Cafe</div>
                  </div>
                  <span className="flex h-8 w-9 items-center justify-center rounded-md border"><Copy className="h-4 w-4 text-muted-foreground" /></span>
                </div>
                <h4 className="mb-1 mt-5 font-semibold">2. Upload the payment screenshot</h4>
                <p className="mb-3 text-xs text-muted-foreground">The screenshot from your app showing the amount, time and transaction ID.</p>
                {attached ? (
                  <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }} className="flex items-center gap-3 rounded-xl border bg-card p-2">
                    <ProofThumb />
                    <div className="min-w-0 flex-1 text-sm">
                      <div className="font-medium">Screenshot added</div>
                      <span className="text-xs text-muted-foreground underline underline-offset-4">Change</span>
                    </div>
                  </motion.div>
                ) : (
                  <span className="relative flex h-10 items-center justify-center rounded-md border border-dashed bg-card text-sm font-medium"><ImageUp className="mr-2 h-4 w-4" /> Choose screenshot<Tap on={p === at("tapChoose")} /></span>
                )}
                <span className={cn("relative mt-4 flex h-10 items-center justify-center rounded-md bg-primary text-sm font-medium text-primary-foreground transition-opacity", !attached && "opacity-50")}>I've paid · send screenshot<Tap on={p === at("tapSend")} /></span>
                {!attached && <p className="mt-2 text-center text-xs text-muted-foreground">Add the screenshot to continue.</p>}
              </div>
            ) : (
              <div className="mt-5 border-t pt-4">
                <h4 className="mb-3 font-semibold">How would you like to pay?</h4>
                <div className="grid grid-cols-2 gap-2">
                  <span className="flex flex-col items-center gap-1 rounded-md border bg-card px-2 py-3 text-center text-sm">
                    <Banknote className="h-5 w-5" />
                    <span className="font-semibold">Cash</span>
                    <span className="text-xs text-muted-foreground">Pay the waiter</span>
                  </span>
                  <span className="relative flex flex-col items-center gap-1 rounded-md border bg-card px-2 py-3 text-center text-sm">
                    <Smartphone className="h-5 w-5" />
                    <span className="font-semibold">Online</span>
                    <span className="text-xs leading-tight text-muted-foreground">Easypaisa, JazzCash or bank</span>
                    <Tap on={p === at("tapOnline")} />
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      </motion.div>
      {/* ready alert */}
      <AnimatePresence>
        {banner && (
          <motion.div
            key={banner}
            initial={reduced ? { opacity: 0 } : { y: -120, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={reduced ? { opacity: 0 } : { y: -120, opacity: 0 }}
            transition={{ duration: 0.5, ease: EASE, delay: 0.2 }}
            className="absolute inset-x-3 top-3 z-40 flex items-center gap-3 rounded-[22px] bg-white/85 px-4 py-3.5 shadow-[0_18px_40px_-12px_oklch(0.2_0.04_50/0.45)] backdrop-blur-xl"
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-warm"><Bell className="h-5 w-5 text-accent-foreground" /></span>
            <span className="min-w-0 flex-1">
              <span className="flex justify-between text-[13px] font-semibold"><span>Melbrew</span><span className="font-normal text-muted-foreground">now</span></span>
              <span className="block text-[14px]">{banner === "ready" ? "Order #12 is ready! Collect it from the counter." : <><strong>Order #12 · Your bill is ready</strong><br />{pkr(TOTAL)}. Tap to pay by cash or online.</>}</span>
            </span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** A tiny stand-in for a wallet app's payment receipt. */
function ProofThumb() {
  return (
    <span aria-hidden className="flex h-20 w-14 flex-col items-center gap-1 rounded-md border bg-[#f3fbf5] px-1.5 pt-2">
      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#1fae5b]"><Check className="h-3 w-3 text-white" /></span>
      <span className="h-1 w-8 rounded bg-[#1fae5b]/60" />
      <span className="font-mono text-[7px] font-bold">{TOTAL.toLocaleString("en-US")}</span>
      <span className="h-0.5 w-9 rounded bg-black/15" />
      <span className="h-0.5 w-7 rounded bg-black/15" />
      <span className="h-0.5 w-8 rounded bg-black/15" />
    </span>
  );
}

function Phone({ p, reduced, placeRef, width }: { p: number; reduced: boolean; placeRef: React.RefObject<HTMLSpanElement>; width: number }) {
  const scale = (width - PHONE_PAD * 2) / 390;
  const screen = p <= at("detected") ? "scan" : p < at("kdsNew") ? "menu" : "status";
  const theme = THEME_PRESETS.warm_classic;
  return (
    <div
      className="relative shrink-0 rounded-[46px] bg-[#1d1611] shadow-[0_30px_60px_-20px_oklch(0.2_0.04_50/0.55),0_0_0_1px_oklch(0.4_0.03_50/0.6)_inset]"
      style={{ width, padding: PHONE_PAD }}
    >
      <div className="relative overflow-hidden rounded-[38px]" style={{ height: 844 * scale }}>
        <div className="absolute left-0 top-0 origin-top-left" style={{ width: 390, height: 844, transform: `scale(${scale})`, ...themeCssVars(theme) }}>
          <AnimatePresence initial={false}>
            {screen === "scan" && (
              <motion.div key="scan" className="absolute inset-0" exit={{ opacity: 0, transition: { delay: 0.55, duration: 0.1 } }}>
                <ScanScreen p={p} reduced={reduced} />
              </motion.div>
            )}
            {screen === "menu" && (
              <motion.div
                key="menu"
                className="absolute inset-0 z-10"
                initial={reduced ? { opacity: 0 } : { clipPath: "circle(0% at 50% 83%)" }}
                animate={reduced ? { opacity: 1 } : { clipPath: "circle(140% at 50% 83%)" }}
                exit={{ opacity: 0, transition: { duration: 0.3 } }}
                transition={{ duration: 0.75, ease: EASE }}
              >
                <MenuScreen p={p} reduced={reduced} placeRef={placeRef} />
              </motion.div>
            )}
            {screen === "status" && (
              <motion.div key="status" className="absolute inset-0 z-20" initial={{ opacity: 0, y: reduced ? 0 : 30 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.45, ease: EASE }}>
                <StatusScreen p={p} reduced={reduced} />
              </motion.div>
            )}
          </AnimatePresence>
          {/* dynamic island */}
          <div className="absolute left-1/2 top-3 z-50 h-[30px] w-[110px] -translate-x-1/2 rounded-full bg-black" />
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Kitchen display                                                     */
/* ------------------------------------------------------------------ */

type Col = "pending" | "preparing" | "ready" | "completed";
const COLS: { status: Col; title: string; icon: typeof Clock; color: string }[] = [
  { status: "pending", title: "New", icon: Clock, color: "border-status-pending bg-status-pending/5" },
  { status: "preparing", title: "Preparing", icon: ChefHat, color: "border-status-preparing bg-status-preparing/5" },
  { status: "ready", title: "Ready", icon: Bell, color: "border-status-ready bg-status-ready/5" },
  { status: "completed", title: "To collect", icon: Wallet, color: "border-accent bg-accent/5" },
];

function useKdsState(p: number) {
  const col: Col | null = p >= at("bill") ? "completed" : p >= at("ready") ? "ready" : p >= at("preparing") ? "preparing" : p >= at("kdsNew") ? "pending" : null;
  const pay: "none" | "claimed" | "paid" = p >= at("paid") ? "paid" : p >= at("claimed") ? "claimed" : "none";
  return { col, pay };
}

function PayBadge({ pay, small }: { pay: "none" | "claimed" | "paid"; small?: boolean }) {
  if (pay === "none") return null;
  return pay === "paid" ? (
    <motion.span initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className={cn("inline-flex items-center gap-1 rounded-full bg-status-ready/15 font-semibold text-status-ready", small ? "px-1.5 text-[10px]" : "px-2 py-0.5 text-xs")}>
      <BadgeCheck className={small ? "h-3 w-3" : "h-3.5 w-3.5"} /> Paid
    </motion.span>
  ) : (
    <motion.span initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-accent/20 font-semibold text-accent-foreground", small ? "px-1.5 text-[10px]" : "px-2 py-0.5 text-xs")}>
      <Wallet className={small ? "h-3 w-3" : "h-3.5 w-3.5"} /> {small ? "Screenshot" : "Check screenshot"}
    </motion.span>
  );
}

function KdsCard({ p, highlight }: { p: number; highlight: boolean }) {
  const { col, pay } = useKdsState(p);
  return (
    <motion.div
      layoutId="kds-order-12"
      transition={{ layout: { duration: 0.6, ease: EASE } }}
      className={cn("rounded-xl border bg-card p-4 transition-shadow duration-700", highlight ? "shadow-[0_0_0_3px_oklch(0.78_0.16_70/0.55),0_10px_30px_-8px_oklch(0.2_0.04_50/0.3)]" : "shadow-soft")}
    >
      <div className="mb-2 flex items-center justify-between">
        <span className="font-mono text-2xl font-bold">#12</span>
        <span className="text-xs text-muted-foreground">7:43 PM</span>
      </div>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-1"><span className="text-sm font-medium">Ali</span><PayBadge pay={pay} /></div>
      <div className="mb-2 text-xs text-muted-foreground">Table 4</div>
      <div className="mb-3 space-y-0.5 border-t pt-2 text-xs text-muted-foreground">
        <div>1× {ITEMS.capp.name}</div>
        <div>1× {ITEMS.burger.name}</div>
      </div>
      <div className="mb-3 text-sm font-semibold">{pkr(TOTAL)}</div>
      {col === "pending" && (
        <span className="relative flex h-9 items-center justify-center rounded-md bg-status-preparing text-sm font-medium text-white">Start Preparing<Tap on={p === at("tapStart")} /></span>
      )}
      {col === "preparing" && (
        <span className="relative flex h-9 items-center justify-center rounded-md bg-status-ready text-sm font-medium text-white"><CheckCircle className="mr-1 h-4 w-4" /> Mark Ready<Tap on={p === at("tapReady")} /></span>
      )}
      {col === "ready" && (
        <span className="relative flex h-9 items-center justify-center rounded-md bg-primary text-sm font-medium text-primary-foreground">Served · collect later<Tap on={p === at("tapServed")} /></span>
      )}
      {col === "completed" && pay === "claimed" && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-2 rounded-lg border border-accent/50 bg-accent/10 p-2">
          <p className="text-xs leading-snug"><strong>Easypaisa</strong> screenshot sent · waiting 1 min</p>
          <span className="flex h-8 items-center justify-center whitespace-nowrap rounded-md border bg-card text-xs font-medium">View screenshot</span>
          <span className="relative flex h-8 items-center justify-center rounded-md bg-status-ready text-xs font-medium text-white">Received<Tap on={p === at("tapReceived")} /></span>
          <span className="flex h-8 items-center justify-center rounded-md border bg-card text-xs font-medium">Not received</span>
        </motion.div>
      )}
      {col === "completed" && pay === "none" && (
        <span className="flex h-9 items-center justify-center rounded-md border text-sm font-medium"><Wallet className="mr-1.5 h-4 w-4" /> Mark paid</span>
      )}
      {col === "completed" && pay === "paid" && (
        <span className="flex h-9 items-center justify-center rounded-md bg-primary text-sm font-medium text-primary-foreground">Complete</span>
      )}
    </motion.div>
  );
}

function OtherCard() {
  return (
    <div className="rounded-xl border bg-card p-4 shadow-soft">
      <div className="mb-2 flex items-center justify-between"><span className="font-mono text-2xl font-bold">#11</span><span className="text-xs text-muted-foreground">7:38 PM</span></div>
      <div className="mb-1 text-sm font-medium">Sara</div>
      <div className="mb-2 text-xs text-muted-foreground">Table 2</div>
      <div className="mb-3 space-y-0.5 border-t pt-2 text-xs text-muted-foreground"><div>2× {ITEMS.latte.name}</div></div>
      <div className="mb-3 text-sm font-semibold">{pkr(ITEMS.latte.price * 2)}</div>
      <span className="flex h-9 items-center justify-center rounded-md bg-status-ready text-sm font-medium text-white"><CheckCircle className="mr-1 h-4 w-4" /> Mark Ready</span>
    </div>
  );
}

function Toast({ show }: { show: boolean }) {
  return (
    <AnimatePresence>
      {show && (
        <motion.div
          initial={{ opacity: 0, x: 40 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: 40 }}
          transition={{ duration: 0.4, ease: EASE, delay: 0.25 }}
          className="absolute right-4 top-4 z-30 flex items-center gap-3 rounded-xl border bg-card px-4 py-3 shadow-warm"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-status-pending/20"><Bell className="h-4 w-4 text-accent-foreground" /></span>
          <span><span className="block text-sm font-semibold">New order #12</span><span className="block text-xs text-muted-foreground">Table 4 · {pkr(TOTAL)}</span></span>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function WindowChrome({ children, compact }: { children: ReactNode; compact?: boolean }) {
  return (
    <div className="flex h-full flex-col overflow-hidden rounded-2xl border bg-background shadow-warm">
      <div className={cn("flex shrink-0 items-center gap-3 border-b bg-muted/60 px-4", compact ? "h-9" : "h-11")}>
        <span className="flex gap-1.5">{["bg-[#E9776C]", "bg-[#EBC15B]", "bg-[#7BC46C]"].map((c) => <span key={c} className={cn("h-3 w-3 rounded-full", c)} />)}</span>
        <span className="mx-auto flex h-6 items-center rounded-md bg-background px-3 text-xs text-muted-foreground">quickwaiterz.com/dashboard</span>
        <span className="w-12" />
      </div>
      {children}
    </div>
  );
}

function KitchenFull({ p, newColRef }: { p: number; newColRef: React.RefObject<HTMLDivElement> }) {
  const { col } = useKdsState(p);
  const highlight = p === at("kdsNew");
  return (
    <WindowChrome>
      <div className="relative flex min-h-0 flex-1">
        <aside className="flex w-[72px] shrink-0 flex-col items-center gap-2 border-r bg-sidebar py-4">
          <span className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-coffee text-accent"><UtensilsCrossed className="h-4 w-4" /></span>
          {[LayoutDashboard, ListOrdered, ReceiptText, QrCode, BarChart3, Settings].map((I, i) => (
            <span key={i} className={cn("flex h-10 w-10 items-center justify-center rounded-lg", i === 1 ? "bg-primary text-primary-foreground" : "text-muted-foreground")}><I className="h-[18px] w-[18px]" /></span>
          ))}
        </aside>
        <div className="relative min-w-0 flex-1 p-6">
          <div className="mb-5 flex items-end justify-between">
            <div>
              <h2 className="font-display text-3xl font-bold">Live Orders</h2>
              <p className="mt-1 text-muted-foreground">Real-time kitchen display. Updates instantly.</p>
            </div>
          </div>
          <div className="grid grid-cols-4 gap-4">
            {COLS.map((c) => {
              const mine = col === c.status;
              const count = (mine ? 1 : 0) + (c.status === "preparing" ? 1 : 0);
              return (
                <div key={c.status} className={cn("rounded-2xl border-2 p-4", c.color)}>
                  <div className="mb-4 flex items-center justify-between">
                    <div className="flex items-center gap-2"><c.icon className="h-5 w-5" /><h3 className="font-display text-lg font-bold">{c.title}</h3></div>
                    <span className="rounded-md bg-secondary/10 px-2 py-0.5 text-xs font-semibold">{count}</span>
                  </div>
                  <div ref={c.status === "pending" ? newColRef : undefined} className="min-h-[300px] space-y-3">
                    {c.status === "preparing" && <OtherCard />}
                    {mine && <KdsCard p={p} highlight={highlight} />}
                    {count === 0 && <div className="py-8 text-center text-sm text-muted-foreground">No orders</div>}
                  </div>
                </div>
              );
            })}
          </div>
          <Toast show={highlight} />
        </div>
      </div>
    </WindowChrome>
  );
}

function KitchenCompact({ p, newColRef }: { p: number; newColRef: React.RefObject<HTMLDivElement> }) {
  const { col, pay } = useKdsState(p);
  const highlight = p === at("kdsNew");
  const action =
    col === "pending" ? { label: "Start", cls: "bg-status-preparing text-white", tap: p === at("tapStart") }
    : col === "preparing" ? { label: "Ready", cls: "bg-status-ready text-white", tap: p === at("tapReady") }
    : col === "ready" ? { label: "Served", cls: "bg-primary text-primary-foreground", tap: p === at("tapServed") }
    : pay === "claimed" ? { label: "Received", cls: "bg-status-ready text-white", tap: p === at("tapReceived") }
    : pay === "paid" ? { label: "Complete", cls: "bg-primary text-primary-foreground", tap: false }
    : { label: "Mark paid", cls: "border bg-card", tap: false };
  return (
    <WindowChrome compact>
      <div className="relative flex-1 p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-display text-xl font-bold">Live Orders</h2>
          <span className="flex items-center gap-1.5 rounded-full bg-status-ready/10 px-2.5 py-1 text-xs font-semibold text-status-ready"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-status-ready" />Live</span>
        </div>
        <div className="grid grid-cols-4 gap-2">
          {COLS.map((c) => (
            <div key={c.status} className={cn("rounded-xl border-2 p-2", c.color)}>
              <div className="mb-2 flex items-center gap-1 text-sm font-bold"><c.icon className="h-3.5 w-3.5" />{c.title}</div>
              <div ref={c.status === "pending" ? newColRef : undefined} className="min-h-[180px]">
                {col === c.status && (
                  <motion.div layoutId="kds-order-12-compact" transition={{ layout: { duration: 0.6, ease: EASE } }} className={cn("rounded-lg border bg-card p-2 transition-shadow duration-700", highlight ? "shadow-[0_0_0_3px_oklch(0.78_0.16_70/0.55)]" : "shadow-soft")}>
                    <div className="font-mono text-xl font-bold">#12</div>
                    <div className="text-xs text-muted-foreground">Ali · Table 4</div>
                    <div className="mb-1 text-xs text-muted-foreground">2 items</div>
                    <div className="mb-2 whitespace-nowrap text-sm font-semibold">{pkr(TOTAL)}</div>
                    <div className="mb-2 min-h-4"><PayBadge pay={pay} small /></div>
                    <span className={cn("relative flex h-8 items-center justify-center rounded-md text-xs font-medium", action.cls)}>{action.label}<Tap on={action.tap} /></span>
                  </motion.div>
                )}
              </div>
            </div>
          ))}
        </div>
        <AnimatePresence>
          {highlight && (
            <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ delay: 0.25, duration: 0.3 }} className="absolute right-3 top-3 z-10 flex items-center gap-2 rounded-lg border bg-card px-3 py-2 text-sm font-semibold shadow-warm">
              <Bell className="h-4 w-4 text-status-pending" /> New order #12
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </WindowChrome>
  );
}

function Kitchen({ p, newColRef }: { p: number; newColRef: React.RefObject<HTMLDivElement> }) {
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const full = width >= 680;
  const design = full ? KDS_FULL : KDS_COMPACT;
  const scale = width ? Math.min(1, width / design.w) : 0;
  return (
    <div ref={ref} className="w-full" style={{ height: scale ? design.h * scale : design.h * 0.8 }}>
      {scale > 0 && (
        <div className="origin-top-left" style={{ width: design.w, height: design.h, transform: `scale(${scale})` }}>
          {full ? <KitchenFull p={p} newColRef={newColRef} /> : <KitchenCompact p={p} newColRef={newColRef} />}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Section                                                             */
/* ------------------------------------------------------------------ */

/** The order ticket's flight from the phone's Place Order button into the kitchen's New column. */
function Flight({ stageRef, fromRef, toRef }: { stageRef: React.RefObject<HTMLDivElement>; fromRef: React.RefObject<HTMLElement>; toRef: React.RefObject<HTMLElement> }) {
  const [path, setPath] = useState<{ x: number[]; y: number[] } | null>(null);
  useLayoutEffect(() => {
    const s = stageRef.current?.getBoundingClientRect();
    const a = fromRef.current?.getBoundingClientRect();
    const b = toRef.current?.getBoundingClientRect();
    if (!s || !a || !b) return;
    const W = 150;
    const x0 = a.left - s.left + a.width / 2 - W / 2;
    const y0 = a.top - s.top - 10;
    const x1 = b.left - s.left + Math.min(b.width, 220) / 2 - W / 2;
    const y1 = b.top - s.top + 10;
    const sideBySide = Math.abs(x1 - x0) > Math.abs(y1 - y0);
    setPath({
      x: [x0, sideBySide ? (x0 + x1) / 2 : x0 + 30, x1],
      y: [y0, sideBySide ? Math.min(y0, y1) - 90 : (y0 + y1) / 2, y1],
    });
  }, [stageRef, fromRef, toRef]);
  if (!path) return null;
  return (
    <motion.div
      aria-hidden
      className="pointer-events-none absolute left-0 top-0 z-40 w-[150px] rounded-xl border bg-card px-3 py-2 shadow-[0_18px_40px_-10px_oklch(0.2_0.04_50/0.45)]"
      initial={{ x: path.x[0], y: path.y[0], opacity: 0, scale: 0.8 }}
      animate={{ x: path.x, y: path.y, opacity: [0, 1, 1, 0], scale: [0.8, 1.05, 0.95] }}
      transition={{ duration: 0.95, ease: [0.45, 0, 0.2, 1], opacity: { duration: 0.95, times: [0, 0.15, 0.85, 1] } }}
    >
      <div className="flex items-center justify-between"><span className="font-mono text-lg font-bold">#12</span><span className="text-[11px] text-muted-foreground">Table 4</span></div>
      <div className="text-[11px] text-muted-foreground">2 items · {pkr(TOTAL)}</div>
    </motion.div>
  );
}

export function LiveDemo() {
  const reduced = !!useReducedMotion();
  const sectionRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [stageWidth, setStageWidth] = useState(0);
  const setStage = useCallback((el: HTMLDivElement | null) => {
    stageRef.current = el;
    if (el) setStageWidth(el.getBoundingClientRect().width);
  }, []);
  const [viewport, setViewport] = useState(() => (typeof window === "undefined" ? { w: 1280, h: 800 } : { w: window.innerWidth, h: window.innerHeight }));
  useEffect(() => {
    const onResize = () => {
      if (stageRef.current) setStageWidth(stageRef.current.getBoundingClientRect().width);
      setViewport({ w: window.innerWidth, h: window.innerHeight });
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  // Desktop: the step rail plus phone and kitchen must fit one screen under the sticky header,
  // so the whole stage is drawn at a fixed size and scaled down to the height that's left.
  const desktop = viewport.w >= 1024;
  const [railRef, railHeight] = useElementHeight<HTMLDivElement>();
  const fitH = viewport.h - HEADER_H - railHeight - 28;
  const stageScale = desktop && stageWidth ? Math.min(1, stageWidth / STAGE.w, Math.max(0.5, fitH / STAGE.h)) : 1;
  const placeRef = useRef<HTMLSpanElement>(null);
  const newColRef = useRef<HTMLDivElement>(null);
  const inView = useInView(sectionRef, { amount: 0.3 });
  const [p, setP] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [pageVisible, setPageVisible] = useState(true);

  // Reduced motion: no autoplay; the visitor steps through on their own.
  useEffect(() => { if (reduced) setPlaying(false); }, [reduced]);
  useEffect(() => {
    const on = () => setPageVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);

  const running = playing && inView && pageVisible;
  useEffect(() => {
    if (!running) return;
    const t = window.setTimeout(() => setP((x) => (x + 1) % PHASES.length), PHASES[p].ms);
    return () => window.clearTimeout(t);
  }, [p, running]);

  const step = stepOf(p);
  const jump = useCallback((i: number) => setP(at(STEPS[i].from)), []);
  const stepEnd = step + 1 < STEPS.length ? at(STEPS[step + 1].from) : PHASES.length;
  const stepStart = at(STEPS[step].from);
  const frac = (p - stepStart) / (stepEnd - stepStart);
  const nextFrac = (p + 1 - stepStart) / (stepEnd - stepStart);

  return (
    <section ref={sectionRef} className="overflow-hidden bg-muted/40 py-16 md:py-20 lg:py-28">
      <Helmet>
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link href="https://fonts.googleapis.com/css2?family=Fraunces:wght@600&display=swap" rel="stylesheet" />
      </Helmet>
      <div className="container mx-auto px-5 lg:px-8">
        <div className="mx-auto mb-8 max-w-2xl text-center md:mb-12">
          <h2 className="text-balance font-display text-3xl font-bold sm:text-4xl md:text-5xl">Watch one order, table to kitchen</h2>
          <p className="mt-4 text-base text-muted-foreground md:text-lg">
            These are the real QuickWaiterz screens: what your customer sees on their phone, and what your staff see on the kitchen screen.
          </p>
        </div>

        {/* "See it in action" lands here, so the rail and the stage below it fill the screen together. */}
        <div id="demo" ref={railRef} className="flex scroll-mt-[72px] flex-col gap-5 pb-6 lg:gap-3 lg:pb-5">
        {/* step rail */}
        <div className="mx-auto flex w-full max-w-6xl items-start gap-3">
          <ol className="grid flex-1 grid-cols-6 gap-2 md:gap-4">
            {STEPS.map((s, i) => {
              const done = i < step;
              const active = i === step;
              return (
                <li key={s.title}>
                  <button
                    type="button"
                    onClick={() => jump(i)}
                    aria-current={active ? "step" : undefined}
                    aria-label={`Step ${i + 1}: ${s.title}`}
                    className="group w-full rounded-md pb-1 pt-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-muted"
                  >
                    <span className="block h-1 overflow-hidden rounded-full bg-foreground/10">
                      <motion.span
                        className="block h-full origin-left rounded-full bg-accent"
                        initial={false}
                        animate={{ scaleX: done ? 1 : active ? (running ? nextFrac : frac) : 0 }}
                        transition={active && running ? { duration: PHASES[p].ms / 1000, ease: "linear" } : { duration: 0.2 }}
                      />
                    </span>
                    <span className={cn("mt-3 hidden text-sm font-semibold transition-colors md:block", active ? "text-foreground" : "text-muted-foreground group-hover:text-foreground")}>
                      {s.title}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
          <button
            type="button"
            onClick={() => setPlaying((v) => !v)}
            aria-label={playing ? "Pause demo" : "Play demo"}
            className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full border bg-card text-foreground shadow-soft transition hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {playing ? <Pause className="h-4 w-4" /> : <Play className="ml-0.5 h-4 w-4" />}
          </button>
        </div>
        {/* active step caption (fixed two-line height on desktop so the stage scale never jumps) */}
        <div className="mx-auto max-w-md text-center lg:min-h-[2.5rem] lg:max-w-3xl" aria-live="off">
          <div className="font-display text-xl font-semibold lg:hidden">{step + 1}. {STEPS[step].title}</div>
          <p className="mt-1 text-sm text-muted-foreground lg:mt-0">{STEPS[step].body}</p>
        </div>
        </div>

        {/* stage */}
        {desktop ? (
          <div ref={setStage} className="relative mx-auto max-w-6xl" style={{ height: STAGE.h * stageScale }}>
            <div
              className="absolute left-1/2 top-0"
              style={{ width: STAGE.w, height: STAGE.h, transform: `translateX(-50%) scale(${stageScale})`, transformOrigin: "top center" }}
            >
              <div className="absolute left-4 top-0 z-20">
                <Phone p={p} reduced={reduced} placeRef={placeRef} width={280} />
              </div>
              <div className="absolute left-[240px] right-0 top-12">
                <Kitchen p={p} newColRef={newColRef} />
              </div>
            </div>
            {p === at("send") && !reduced && <Flight stageRef={stageRef} fromRef={placeRef} toRef={newColRef} />}
          </div>
        ) : (
          <div ref={setStage} className="relative mx-auto flex max-w-6xl flex-col items-center gap-6">
            <div className="relative z-20">
              <Phone p={p} reduced={reduced} placeRef={placeRef} width={stageWidth && stageWidth < 400 ? 250 : 280} />
            </div>
            <div className="w-full max-w-[680px]">
              <Kitchen p={p} newColRef={newColRef} />
            </div>
            {p === at("send") && !reduced && <Flight stageRef={stageRef} fromRef={placeRef} toRef={newColRef} />}
          </div>
        )}
      </div>
    </section>
  );
}
