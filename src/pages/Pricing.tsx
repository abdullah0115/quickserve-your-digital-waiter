import { useState, useEffect } from "react";
import { motion } from "framer-motion";
import { Check, MapPin, MessageCircle, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SEO } from "@/components/SEO";
import { MarketingNav, MarketingFooter } from "@/components/marketing/MarketingShell";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { cn } from "@/lib/utils";
import { whatsappLink } from "@/lib/site";

type Region = "Pakistan" | "International";

interface PlanConfig {
  plan_type: string;
  name: string;
  currency: string | null;
  monthly_price: number;
  setup_fee: number;
  features: string[];
  requires_city_match: boolean;
  display_order: number;
}

// Which plan_type shows under each region toggle. There's no self-serve
// trial any more — access is invite-only and every account is activated by
// hand — so each region shows just its one paid plan.
const REGION_PLANS: Record<Region, string[]> = {
  Pakistan: ["managed_pkr"],
  International: ["international_usd"],
};

export default function Pricing() {
  const { user } = useAuth();
  const [plans, setPlans] = useState<PlanConfig[]>([]);
  const [region, setRegion] = useState<Region>("Pakistan");
  const [managedEligible, setManagedEligible] = useState(true); // true = show without a caveat until we know otherwise

  useEffect(() => {
    supabase
      .from("plan_configs")
      .select("*")
      .eq("is_active", true)
      .order("display_order")
      .then(({ data }) => {
        if (data) setPlans(data as unknown as PlanConfig[]);
      });
  }, []);

  // If a logged-in business owner is viewing this to upgrade, default the
  // region toggle to where their business actually is, and check their real
  // city against the Managed Setup coverage list — otherwise (anonymous
  // visitor, no business yet) the toggle defaults to Pakistan and Managed
  // Setup is shown with a "Karachi only" note rather than a hard guess.
  useEffect(() => {
    if (!user) return;
    (async () => {
      const { data: biz } = await supabase
        .from("businesses")
        .select("country, city")
        .eq("owner_id", user.id)
        .limit(1)
        .maybeSingle();
      if (!biz) return;
      if (biz.country && biz.country !== "Pakistan") setRegion("International");
      if (biz.city) {
        const { data: eligible } = await supabase.rpc("is_managed_setup_eligible", { p_city: biz.city });
        setManagedEligible(!!eligible);
      }
    })();
  }, [user]);

  const visiblePlans = REGION_PLANS[region]
    .map((type) => plans.find((p) => p.plan_type === type))
    .filter((p): p is PlanConfig => !!p);

  const formatPrice = (p: PlanConfig) => {
    const symbol = p.currency === "USD" ? "$" : "PKR ";
    return `${symbol}${p.monthly_price.toLocaleString()}`;
  };


  return (
    <>
      <SEO
        title="Pricing — QuickWaiterz QR Ordering System"
        description="Simple pricing for QuickWaiterz's QR code menu ordering software: a managed Pakistan (PKR) plan with setup done for you, or an international (USD) plan for restaurants."
      />
      <div className="min-h-screen bg-background">
        <MarketingNav />

        <section className="container mx-auto px-5 lg:px-8 pt-10 md:pt-16 pb-10 md:pb-12 text-center">
          <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}>
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-accent/15 border border-accent/30 mb-5">
              <Sparkles className="w-3.5 h-3.5 text-accent" />
              <span className="text-xs font-medium">Simple, fair pricing</span>
            </div>
            <h1 className="font-display text-4xl sm:text-5xl md:text-6xl font-bold text-balance">
              Pricing that scales with you
            </h1>
            <p className="mt-4 md:mt-5 text-base md:text-lg text-muted-foreground max-w-xl mx-auto">
              One simple monthly plan. We onboard every restaurant personally — message us and we'll get you set up.
            </p>

            <div className="mt-8 md:mt-10 inline-flex items-center bg-muted rounded-full p-1.5 border">
              <button
                onClick={() => setRegion("Pakistan")}
                className={cn(
                  "px-4 sm:px-5 py-2 rounded-full text-sm font-medium transition",
                  region === "Pakistan" ? "bg-background shadow-soft text-foreground" : "text-muted-foreground"
                )}
              >
                Pakistan (PKR)
              </button>
              <button
                onClick={() => setRegion("International")}
                className={cn(
                  "px-4 sm:px-5 py-2 rounded-full text-sm font-medium transition",
                  region === "International" ? "bg-background shadow-soft text-foreground" : "text-muted-foreground"
                )}
              >
                International (USD)
              </button>
            </div>
          </motion.div>
        </section>

        <section className="container mx-auto px-5 lg:px-8 pb-16">
          <div className="grid gap-6 mx-auto max-w-md">
            {visiblePlans.map((plan, i) => {
              const isManaged = plan.plan_type === "managed_pkr";
              return (
                <motion.div
                  key={plan.plan_type}
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: i * 0.07 }}
                  className="relative rounded-3xl border border-accent bg-card p-6 sm:p-7 flex flex-col shadow-warm ring-1 ring-accent/20"
                >
                  <div className="absolute -top-3 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-gradient-warm text-accent-foreground text-xs font-semibold shadow-soft">
                    BY INVITATION
                  </div>
                  <div className="mb-5">
                    <h2 className="font-display text-xl font-bold">{plan.name}</h2>
                    {isManaged && (
                      <div className="inline-flex items-center gap-1 text-xs text-secondary mt-1.5">
                        <MapPin className="w-3 h-3" /> Karachi & select cities only
                      </div>
                    )}
                  </div>

                  <div className="mb-2">
                    <div className="flex items-baseline gap-1">
                      <span className="font-mono text-4xl font-bold">{formatPrice(plan)}</span>
                      <span className="text-muted-foreground text-sm">/mo</span>
                    </div>
                    {isManaged && plan.setup_fee > 0 && (
                      <div className="text-xs text-secondary mt-1">
                        + PKR {plan.setup_fee.toLocaleString()} minimum one-time setup fee (up to 10 tables)
                      </div>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground mb-4">
                    Taxes may apply.
                  </p>

                  <ul className="space-y-3 mb-8 flex-1">
                    {(plan.features ?? []).map((f) => (
                      <li key={f} className="flex items-start gap-2.5 text-sm">
                        <Check className="w-4 h-4 text-secondary mt-0.5 shrink-0" />
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>

                  <a href={whatsappLink(`Hi! I'm interested in the QuickWaiterz ${plan.name} plan for my restaurant.`)} target="_blank" rel="noreferrer">
                    <Button className="w-full h-11 bg-primary hover:bg-primary-hover text-primary-foreground">
                      <MessageCircle className="w-4 h-4 mr-1.5" /> Get Access on WhatsApp
                    </Button>
                  </a>
                  {isManaged && !managedEligible && (
                    <p className="text-xs text-destructive mt-2 text-center">
                      Managed Setup isn't available in your city yet. Contact us to discuss availability.
                    </p>
                  )}
                </motion.div>
              );
            })}
          </div>

          {region === "Pakistan" && (
            <p className="text-center text-sm text-muted-foreground mt-8">
              Managed setup availability depends on your city. Contact us to discuss coverage.
            </p>
          )}
          <p className="text-center text-sm text-muted-foreground mt-4 max-w-md mx-auto">
            Access is by invitation while we onboard restaurants one by one. Already set up?{" "}
            <a href="/auth" className="text-secondary font-medium hover:underline">Sign in</a>.
          </p>
        </section>

        <MarketingFooter />
      </div>
    </>
  );
}
