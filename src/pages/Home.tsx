import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { ArrowRight, QrCode, Monitor, Smartphone, BarChart3, Zap, Lock, Check, Sparkles, ShieldCheck, KeyRound, Database, Radar, MessageCircle, UtensilsCrossed, Rocket, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SEO } from "@/components/SEO";
import { MarketingNav, MarketingFooter } from "@/components/marketing/MarketingShell";
import { LiveDemo } from "@/components/marketing/LiveDemo";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { SITE_URL, whatsappLink } from "@/lib/site";
import heroImg from "@/assets/hero-cafe.jpg";
import heroImgWebp from "@/assets/hero-cafe.webp";
import featureImg from "@/assets/feature-qr.jpg";
import featureImgWebp from "@/assets/feature-qr.webp";

const features = [
  { icon: QrCode, title: "QR Code Ordering", description: "Customers scan, order, and track all from their phone. Zero app downloads required." },
  { icon: Monitor, title: "Live Kitchen Display", description: "Real time order queue with status updates. Your staff stays perfectly in sync." },
  { icon: Smartphone, title: "Live Order Status", description: "Customers get real-time order updates with a sound alert the moment it's ready right on their phone, no app or WhatsApp needed." },
  { icon: BarChart3, title: "Sales Analytics", description: "Track daily revenue, bestsellers, and peak hours. Grow your business with data." },
  { icon: Zap, title: "Lightning Fast", description: "Orders appear instantly. Updates in real time. Built for high-traffic rushes." },
  { icon: Lock, title: "Secure & Reliable", description: "Strict, database level access controls keep every business's orders and data completely isolated from every other." },
];

const securityPoints = [
  {
    icon: QrCode,
    title: "Tables can't be spoofed",
    description: "Each table's QR code is a random, unguessable link. The table a customer is ordering for is always verified on our server — never taken from what a browser claims.",
  },
  {
    icon: Database,
    title: "Your data stays yours",
    description: "Every business's menu, orders, and customer details are isolated at the database level. No other business — and no customer — can ever read or change data that isn't theirs.",
  },
  {
    icon: KeyRound,
    title: "Prices set your side, always",
    description: "Order totals are recalculated from your live menu on our server for every single order. A tampered request from a customer's device can never change what they're charged.",
  },
  {
    icon: Radar,
    title: "No double-booked tables",
    description: "Only one active order per table at a time — enforced atomically at the database level, not just checked in the app, so it holds even if two orders land at the exact same instant.",
  },
];

const steps = [
  { icon: MessageCircle, title: "Message us on WhatsApp", description: "Tell us about your restaurant — tables, menu, how you take orders today. We'll answer any questions." },
  { icon: UtensilsCrossed, title: "We set everything up", description: "We put your menu online, create a QR code for every table and get your kitchen screen ready." },
  { icon: Rocket, title: "Go live", description: "Customers scan, order and get notified when it's ready. You see every order live, from day one." },
];

export default function Home() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const accessHref = whatsappLink();

  // Sourced from the same plan_configs table Pricing.tsx reads, rather than
  // hardcoded here, so this structured data can't silently drift out of
  // sync with the real price shown at checkout — that mismatch is exactly
  // what got this site's Paddle domain rejected the first time.
  const [homePlans, setHomePlans] = useState<{ plan_type: string; monthly_price: number; currency: string }[]>([]);
  useEffect(() => {
    supabase
      .from("plan_configs")
      .select("plan_type,monthly_price,currency")
      .eq("is_active", true)
      .in("plan_type", ["managed_pkr", "international_usd"])
      .then(({ data }) => setHomePlans((data as typeof homePlans) ?? []));
  }, []);

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "QuickWaiterz",
    description: "QR code menu ordering and kitchen display system for restaurants and cafes.",
    applicationCategory: "Restaurant Management Software",
    operatingSystem: "Web",
    ...(homePlans.length > 0 && {
      offers: homePlans.map((p) => ({
        "@type": "Offer",
        price: String(p.monthly_price),
        priceCurrency: p.currency,
        url: `${SITE_URL}/pricing`,
      })),
    }),
  };

  return (
    <>
      <SEO
        title="QuickWaiterz | QR Code Menu & Ordering for Restaurants"
        description="QuickWaiterz is a QR code menu ordering system for restaurants and cafes — contactless ordering, live kitchen display, and real-time order tracking."
        image={heroImg}
        jsonLd={jsonLd}
      />
      <div className="min-h-screen bg-background">
        <MarketingNav />

        {/* HERO */}
        <section className="relative overflow-hidden">
          <div className="absolute inset-0 pattern-warm opacity-60" />
          <div className="container mx-auto px-5 lg:px-8 pt-10 pb-16 md:pt-16 md:pb-24 lg:pt-24 lg:pb-32 relative">
            <div className="grid lg:grid-cols-2 gap-12 lg:gap-16 items-center">
              <motion.div
                initial={{ opacity: 0, y: 24 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.6 }}
              >
                <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-accent/15 text-accent-foreground border border-accent/30 mb-5 md:mb-6">
                  <Sparkles className="w-3.5 h-3.5 text-accent" />
                  <span className="text-xs font-medium">Now onboarding restaurants · We set it up for you</span>
                </div>
                <h1 className="font-display text-[2.6rem] sm:text-5xl md:text-6xl lg:text-7xl font-bold leading-[1.05] text-balance">
                  Eliminate the queue.
                  <br />
                  <span className="text-accent">Elevate</span> the experience.
                </h1>
                <p className="mt-5 md:mt-6 text-base sm:text-lg md:text-xl text-muted-foreground max-w-xl leading-relaxed">
                  The smart QR ordering system for modern cafes and restaurants. Customers order from their table, your kitchen sees it instantly. No more shouting. No more chaos.
                </p>
                <div className="mt-7 md:mt-8 flex flex-col sm:flex-row gap-3">
                  {user ? (
                    <Button size="lg" onClick={() => navigate("/dashboard")} className="w-full sm:w-auto bg-primary hover:bg-primary-hover text-primary-foreground h-12 px-7 text-base shadow-warm">
                      Open Dashboard <ArrowRight className="ml-2 w-4 h-4" />
                    </Button>
                  ) : (
                    <a href={accessHref} target="_blank" rel="noreferrer" className="w-full sm:w-auto">
                      <Button size="lg" className="w-full bg-primary hover:bg-primary-hover text-primary-foreground h-12 px-7 text-base shadow-warm">
                        <MessageCircle className="mr-2 w-4 h-4" /> Get Access on WhatsApp
                      </Button>
                    </a>
                  )}
                  <a href="#demo" className="w-full sm:w-auto">
                    <Button size="lg" variant="outline" className="w-full h-12 px-7 text-base">
                      <Play className="mr-2 w-4 h-4" /> See it in action
                    </Button>
                  </a>
                </div>
                <div className="mt-7 md:mt-10 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-muted-foreground">
                  <div className="flex items-center gap-2"><Check className="w-4 h-4 text-secondary" /> No app for customers</div>
                  <div className="flex items-center gap-2"><Check className="w-4 h-4 text-secondary" /> Setup done for you</div>
                </div>
              </motion.div>

              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.7, delay: 0.1 }}
                className="relative"
              >
                <div className="absolute -inset-6 bg-gradient-warm opacity-20 blur-3xl rounded-full" />
                <picture>
                  <source srcSet={heroImgWebp} type="image/webp" />
                  <img
                    src={heroImg}
                    alt="Modern cafe interior with friendly barista"
                    width={1600}
                    height={1200}
                    fetchPriority="high"
                    className="relative rounded-3xl shadow-warm w-full h-auto object-cover aspect-4/3"
                  />
                </picture>
                <motion.div
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.5 }}
                  className="absolute -bottom-5 left-3 sm:-bottom-6 sm:-left-6 bg-card rounded-2xl shadow-warm p-3 sm:p-4 border w-48 sm:w-56"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-status-ready/15 flex items-center justify-center">
                      <Check className="w-5 h-5 text-status-ready" />
                    </div>
                    <div>
                      <div className="text-xs text-muted-foreground">Order #042</div>
                      <div className="font-semibold text-sm">Ready for pickup</div>
                    </div>
                  </div>
                </motion.div>
                <motion.div
                  initial={{ opacity: 0, y: -20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.7 }}
                  className="absolute -top-4 right-3 sm:-right-4 bg-gradient-coffee text-primary-foreground rounded-2xl shadow-warm p-3 sm:p-4 w-40 sm:w-44"
                >
                  <div className="text-xs text-accent">Today's Revenue</div>
                  <div className="font-mono text-lg sm:text-xl font-bold">PKR 47,820</div>
                  <div className="text-xs text-primary-foreground/70 mt-0.5">Live sales view</div>
                </motion.div>
              </motion.div>
            </div>
          </div>
        </section>

        {/* LIVE DEMO — one order, scan to paid */}
        <LiveDemo />

        {/* FEATURES */}
        <section id="features" className="py-16 md:py-20 lg:py-28 scroll-mt-16">
          <div className="container mx-auto px-5 lg:px-8">
            <div className="text-center max-w-2xl mx-auto mb-10 md:mb-16">
              <div className="inline-block px-3 py-1 rounded-full bg-secondary/10 text-secondary text-xs font-medium mb-4">
                EVERYTHING YOU NEED
              </div>
              <h2 className="font-display text-3xl sm:text-4xl md:text-5xl font-bold text-balance">
                Built for the way restaurants really work
              </h2>
              <p className="mt-4 text-base md:text-lg text-muted-foreground">
                From the first scan to the final receipt — every detail, perfectly orchestrated.
              </p>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-6">
              {features.map((f, i) => (
                <motion.div
                  key={f.title}
                  initial={{ opacity: 0, y: 20 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ delay: i * 0.05 }}
                  className="group flex gap-4 sm:block p-5 sm:p-7 rounded-2xl bg-card border hover:shadow-warm transition-all hover:-translate-y-1"
                >
                  <div className="w-11 h-11 sm:w-12 sm:h-12 shrink-0 rounded-xl bg-gradient-warm flex items-center justify-center sm:mb-5 shadow-soft group-hover:shadow-glow transition">
                    <f.icon className="w-5 h-5 sm:w-6 sm:h-6 text-accent-foreground" />
                  </div>
                  <div>
                    <h3 className="font-display text-lg sm:text-xl font-semibold mb-1 sm:mb-2">{f.title}</h3>
                    <p className="text-muted-foreground text-sm leading-relaxed">{f.description}</p>
                  </div>
                </motion.div>
              ))}
            </div>
          </div>
        </section>

        {/* SHOWCASE */}
        <section className="py-16 md:py-20 lg:py-28 bg-muted/40 overflow-hidden">
          <div className="container mx-auto px-5 lg:px-8 grid lg:grid-cols-2 gap-10 md:gap-12 items-center">
            <motion.div
              initial={{ opacity: 0, x: -30 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ once: true }}
            >
              <picture>
                <source srcSet={featureImgWebp} type="image/webp" />
                <img
                  src={featureImg}
                  loading="lazy"
                  alt="QR ordering on phone with coffee and pastry"
                  width={1200}
                  height={1200}
                  className="rounded-3xl shadow-warm w-full"
                />
              </picture>
            </motion.div>
            <motion.div
              initial={{ opacity: 0, x: 30 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ once: true }}
            >
              <h2 className="font-display text-3xl sm:text-4xl md:text-5xl font-bold mb-5 md:mb-6 text-balance">
                One scan. Endless possibilities.
              </h2>
              <p className="text-base md:text-lg text-muted-foreground mb-7 md:mb-8 leading-relaxed">
                Your customers scan a QR code, browse your beautifully presented menu, place their order, and track it in real time. No app downloads. No friction.
              </p>
              <ul className="space-y-3 mb-8">
                {[
                  "Beautiful, mobile-first menu — instantly",
                  "Live order status from kitchen to counter",
                  "Token-based pickup — no name shouting",
                  "Built-in analytics for every order",
                ].map((p) => (
                  <li key={p} className="flex items-start gap-3">
                    <div className="mt-0.5 w-5 h-5 rounded-full bg-secondary/15 flex items-center justify-center shrink-0">
                      <Check className="w-3 h-3 text-secondary" />
                    </div>
                    <span className="text-foreground">{p}</span>
                  </li>
                ))}
              </ul>
              <a href="#how-it-works">
                <Button size="lg" className="w-full sm:w-auto bg-secondary hover:bg-secondary-hover text-secondary-foreground h-12 px-7">
                  See how we set you up <ArrowRight className="ml-2 w-4 h-4" />
                </Button>
              </a>
            </motion.div>
          </div>
        </section>

        {/* HOW IT WORKS — access is invite-only, set up by hand */}
        <section id="how-it-works" className="py-16 md:py-20 lg:py-28 scroll-mt-16">
          <div className="container mx-auto px-5 lg:px-8">
            <div className="text-center max-w-2xl mx-auto mb-10 md:mb-16">
              <div className="inline-block px-3 py-1 rounded-full bg-secondary/10 text-secondary text-xs font-medium mb-4">
                HOW IT WORKS
              </div>
              <h2 className="font-display text-3xl sm:text-4xl md:text-5xl font-bold text-balance">
                Live in three simple steps
              </h2>
              <p className="mt-4 text-base md:text-lg text-muted-foreground">
                We onboard every restaurant personally, so you never have to figure it out alone.
              </p>
            </div>
            <ol className="grid md:grid-cols-3 gap-3 md:gap-6 max-w-5xl mx-auto">
              {steps.map((st, i) => (
                <motion.li
                  key={st.title}
                  initial={{ opacity: 0, y: 20 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ delay: i * 0.08 }}
                  className="relative flex md:flex-col gap-4 p-5 md:p-7 rounded-2xl bg-card border"
                >
                  <div className="relative shrink-0">
                    <div className="w-11 h-11 md:w-12 md:h-12 rounded-xl bg-gradient-coffee flex items-center justify-center">
                      <st.icon className="w-5 h-5 text-accent" />
                    </div>
                    <span className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-accent text-accent-foreground text-xs font-bold flex items-center justify-center">
                      {i + 1}
                    </span>
                  </div>
                  <div>
                    <h3 className="font-display text-lg md:text-xl font-semibold mb-1">{st.title}</h3>
                    <p className="text-muted-foreground text-sm leading-relaxed">{st.description}</p>
                  </div>
                </motion.li>
              ))}
            </ol>
          </div>
        </section>

        {/* SECURITY */}
        <section id="security" className="py-16 md:py-20 lg:py-28 bg-muted/40">
          <div className="container mx-auto px-5 lg:px-8">
            <div className="text-center max-w-2xl mx-auto mb-10 md:mb-16">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-secondary/10 text-secondary text-xs font-medium mb-4">
                <ShieldCheck className="w-3.5 h-3.5" /> TRUST &amp; SECURITY
              </div>
              <h2 className="font-display text-3xl sm:text-4xl md:text-5xl font-bold text-balance">
                Security isn't an afterthought
              </h2>
              <p className="mt-4 text-base md:text-lg text-muted-foreground">
                Every order that flows through QuickWaiterz is verified server-side — here's exactly what that means for you and your customers.
              </p>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-6">
              {securityPoints.map((s, i) => (
                <motion.div
                  key={s.title}
                  initial={{ opacity: 0, y: 20 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ delay: i * 0.05 }}
                  className="flex gap-4 sm:block p-5 sm:p-6 rounded-2xl bg-card border border-secondary/20 hover:shadow-warm transition-all"
                >
                  <div className="w-11 h-11 shrink-0 rounded-xl bg-secondary/10 flex items-center justify-center sm:mb-4">
                    <s.icon className="w-5 h-5 text-secondary" />
                  </div>
                  <div>
                    <h3 className="font-display text-base font-semibold mb-1 sm:mb-2">{s.title}</h3>
                    <p className="text-muted-foreground text-sm leading-relaxed">{s.description}</p>
                  </div>
                </motion.div>
              ))}
            </div>
          </div>
        </section>

        {/* CTA */}
        <section className="py-16 md:py-24">
          <div className="container mx-auto px-5 lg:px-8">
            <div className="relative overflow-hidden rounded-3xl bg-gradient-coffee px-6 py-12 sm:p-12 lg:p-20 text-center shadow-warm">
              <div className="absolute inset-0 pattern-warm opacity-30" />
              <div className="relative max-w-2xl mx-auto">
                <h2 className="font-display text-3xl sm:text-4xl md:text-5xl font-bold text-primary-foreground mb-4 md:mb-5 text-balance">
                  Ready to transform your service?
                </h2>
                <p className="text-base md:text-lg text-primary-foreground/80 mb-7 md:mb-8">
                  Message us on WhatsApp. We'll show you a live demo and set everything up for your restaurant.
                </p>
                <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
                  <a href={accessHref} target="_blank" rel="noreferrer" className="w-full sm:w-auto">
                    <Button size="lg" className="w-full bg-accent hover:bg-accent-hover text-accent-foreground h-12 px-8 text-base shadow-glow font-semibold">
                      <MessageCircle className="mr-2 w-4 h-4" /> Get Access on WhatsApp
                    </Button>
                  </a>
                  {!user && (
                    <Link to="/auth" className="text-sm text-primary-foreground/80 hover:text-primary-foreground underline-offset-4 hover:underline">
                      Already have an account? Sign in
                    </Link>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>

        <MarketingFooter />
      </div>
    </>
  );
}
