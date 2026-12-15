import { Link, useNavigate } from "react-router-dom";
import { Coffee, Menu as MenuIcon, MessageCircle, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { whatsappLink } from "@/lib/site";

export function MarketingNav() {
  const [open, setOpen] = useState(false);
  const { user } = useAuth();
  const navigate = useNavigate();

  return (
    <header className="sticky top-0 z-50 backdrop-blur-xl bg-background/80 border-b border-border/50">
      <div className="container mx-auto px-4 lg:px-8 h-16 flex items-center justify-between">
        <Link to="/" className="flex items-center gap-2 group">
          <div className="w-9 h-9 rounded-xl bg-gradient-coffee flex items-center justify-center shadow-soft group-hover:shadow-warm transition-shadow">
            <Coffee className="w-5 h-5 text-accent" strokeWidth={2.5} />
          </div>
          <span className="font-display text-xl font-bold tracking-tight">QuickWaiterz</span>
        </Link>

        <nav className="hidden md:flex items-center gap-8">
          <Link to="/" className="text-sm font-medium text-muted-foreground hover:text-foreground transition">Home</Link>
          <Link to="/pricing" className="text-sm font-medium text-muted-foreground hover:text-foreground transition">Pricing</Link>
          <a href="/#features" className="text-sm font-medium text-muted-foreground hover:text-foreground transition">Features</a>
          <a href="/#how-it-works" className="text-sm font-medium text-muted-foreground hover:text-foreground transition">How it works</a>
          <Link to="/demo" className="text-sm font-medium text-muted-foreground hover:text-foreground transition inline-flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-accent" /> Live demo
          </Link>
        </nav>

        <div className="hidden md:flex items-center gap-3">
          {user ? (
            <Button onClick={() => navigate("/dashboard")} className="bg-primary hover:bg-primary-hover text-primary-foreground">
              Dashboard
            </Button>
          ) : (
            <>
              <Button variant="ghost" onClick={() => navigate("/auth")}>Sign In</Button>
              <a href={whatsappLink()} target="_blank" rel="noreferrer">
                <Button className="bg-primary hover:bg-primary-hover text-primary-foreground">
                  <MessageCircle className="w-4 h-4 mr-1.5" /> Get Access
                </Button>
              </a>
            </>
          )}
        </div>

        <button
          className="md:hidden w-10 h-10 -mr-2 rounded-xl flex items-center justify-center hover:bg-muted transition"
          onClick={() => setOpen(!open)}
          aria-label={open ? "Close menu" : "Open menu"}
          aria-expanded={open}
        >
          {open ? <X className="w-5 h-5" /> : <MenuIcon className="w-5 h-5" />}
        </button>
      </div>

      {open && (
        <div className="md:hidden border-t bg-background shadow-warm">
          <div className="container mx-auto px-4 py-3 flex flex-col">
            {[
              { to: "/", label: "Home" },
              { to: "/#features", label: "Features" },
              { to: "/#how-it-works", label: "How it works" },
              { to: "/pricing", label: "Pricing" },
              { to: "/demo", label: "Live demo" },
            ].map((l) => (
              <a key={l.label} href={l.to} onClick={() => setOpen(false)} className="py-3 text-base font-medium border-b border-border/60">
                {l.label}
              </a>
            ))}
            <div className="grid gap-2.5 pt-4 pb-2">
              {user ? (
                <Button onClick={() => navigate("/dashboard")} className="w-full h-11 bg-primary text-primary-foreground">Dashboard</Button>
              ) : (
                <>
                  <a href={whatsappLink()} target="_blank" rel="noreferrer">
                    <Button className="w-full h-11 bg-primary text-primary-foreground">
                      <MessageCircle className="w-4 h-4 mr-1.5" /> Get Access on WhatsApp
                    </Button>
                  </a>
                  <Button variant="outline" onClick={() => navigate("/auth")} className="w-full h-11">Sign In</Button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </header>
  );
}

export function MarketingFooter() {
  return (
    <footer className="border-t bg-muted/30 mt-12 md:mt-24">
      <div className="container mx-auto px-4 lg:px-8 py-12 grid grid-cols-2 md:grid-cols-5 gap-8">
        <div className="col-span-2">
          <div className="flex items-center gap-2 mb-3">
            <div className="w-8 h-8 rounded-lg bg-gradient-coffee flex items-center justify-center">
              <Coffee className="w-4 h-4 text-accent" />
            </div>
            <span className="font-display text-lg font-bold">QuickWaiterz</span>
          </div>
          <p className="text-sm text-muted-foreground max-w-md">
            The smart QR ordering and queue management system for modern cafes and restaurants.
          </p>
        </div>
        <div>
          <h3 className="font-semibold mb-3 text-sm">Product</h3>
          <ul className="space-y-2 text-sm text-muted-foreground">
            <li><Link to="/pricing" className="hover:text-foreground">Pricing</Link></li>
            <li><a href="/#features" className="hover:text-foreground">Features</a></li>
            <li><a href="/#how-it-works" className="hover:text-foreground">How it works</a></li>
          </ul>
        </div>
        <div>
          <h3 className="font-semibold mb-3 text-sm">Company</h3>
          <ul className="space-y-2 text-sm text-muted-foreground">
            <li><a href={whatsappLink()} target="_blank" rel="noreferrer" className="hover:text-foreground">Contact (WhatsApp)</a></li>
            <li><Link to="/blog" className="hover:text-foreground">Blog</Link></li>
          </ul>
        </div>
        <div>
          <h3 className="font-semibold mb-3 text-sm">Legal</h3>
          <ul className="space-y-2 text-sm text-muted-foreground">
            <li><Link to="/privacy" className="hover:text-foreground">Privacy Policy</Link></li>
            <li><Link to="/terms" className="hover:text-foreground">Terms of Service</Link></li>
            <li><Link to="/refund" className="hover:text-foreground">Refund Policy</Link></li>
          </ul>
        </div>
      </div>
      <div className="border-t">
        <div className="container mx-auto px-4 py-6 text-center text-xs text-muted-foreground">
          © {new Date().getFullYear()} QuickWaiterz. Crafted with care.
        </div>
      </div>
    </footer>
  );
}
