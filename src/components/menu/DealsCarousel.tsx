import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, PackagePlus, Plus, Check } from "lucide-react";
import type { Item } from "@/hooks/useOfflineMenu";
import { dealRegularPrice, describeDeal, isDealAvailable } from "@/lib/deals";

interface Props {
  items: Item[];
  search: string;
  onAdd: (deal: Item) => void;
  quantityInCart: (id: string) => number;
}

export function DealsCarousel({ items, search, onAdd, quantityInCart }: Props) {
  const track = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const [edges, setEdges] = useState({ start: true, end: false });
  const deals = items.filter(
    (item) =>
      item.is_deal &&
      isDealAvailable(item, items) &&
      `${item.name} ${item.description ?? ""} ${describeDeal(item, items)}`
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  const dealIds = deals.map((deal) => deal.id).join(",");
  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const measure = () =>
      setEdges({
        start: el.scrollLeft < 2,
        end: el.scrollWidth - el.clientWidth - el.scrollLeft < 2,
      });
    el.scrollLeft = 0;
    setActive(0);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [dealIds]);
  if (!deals.length) return null;

  const goTo = (index: number) => {
    const child = track.current?.children[index] as HTMLElement | undefined;
    if (child && track.current)
      track.current.scrollTo({
        left: child.offsetLeft - track.current.offsetLeft,
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      });
  };
  const controlStyle = {
    borderColor: "var(--theme-accent-light)",
    color: "var(--theme-accent)",
    background: "var(--theme-card-bg)",
  };

  return (
    <section aria-label="Combo deals" className="mb-10" style={{ color: "var(--theme-text)" }}>
      <div className="flex items-center justify-between gap-4 mb-4">
        <div>
          <h2
            className="text-2xl"
            style={{
              fontFamily: "var(--theme-font-heading)",
              fontWeight: "var(--theme-heading-weight)",
            }}
          >
            Better together
          </h2>
          <p className="text-sm mt-1" style={{ color: "var(--theme-text-muted)" }}>
            Your favourites, in one combo.
          </p>
        </div>
        {deals.length > 1 && (
          <div className="flex gap-2">
            <button
              type="button"
              aria-label="Previous deal"
              disabled={edges.start}
              className="h-11 w-11 rounded-full border flex items-center justify-center disabled:opacity-40"
              style={controlStyle}
              onClick={() => goTo(Math.max(active - 1, 0))}
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              aria-label="Next deal"
              disabled={edges.end}
              className="h-11 w-11 rounded-full border flex items-center justify-center disabled:opacity-40"
              style={controlStyle}
              onClick={() => goTo(Math.min(active + 1, deals.length - 1))}
            >
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
      <div
        ref={track}
        className="relative flex gap-4 overflow-x-auto snap-x snap-mandatory pb-3 [scrollbar-width:thin]"
        onScroll={() => {
          const el = track.current;
          if (!el) return;
          setEdges({
            start: el.scrollLeft < 2,
            end: el.scrollWidth - el.clientWidth - el.scrollLeft < 2,
          });
          const children = Array.from(el.children) as HTMLElement[];
          let closest = 0;
          children.forEach((child, index) => {
            if (
              Math.abs(child.offsetLeft - el.offsetLeft - el.scrollLeft) <
              Math.abs(children[closest].offsetLeft - el.offsetLeft - el.scrollLeft)
            )
              closest = index;
          });
          setActive(closest);
        }}
      >
        {deals.map((deal, index) => {
          const saving =
            Math.round((dealRegularPrice(deal, items) - Number(deal.price)) * 100) / 100;
          const count = quantityInCart(deal.id);
          return (
            <article
              key={deal.id}
              aria-label={`${deal.name}, deal ${index + 1} of ${deals.length}`}
              className="snap-start shrink-0 w-full md:w-[calc(50%-8px)] overflow-hidden border flex flex-col"
              style={{
                background: "var(--theme-card-bg)",
                borderColor: "var(--theme-accent-light)",
                borderRadius: "var(--theme-radius)",
              }}
            >
              {deal.image_url ? (
                <img
                  src={deal.image_url}
                  alt={deal.name}
                  loading="lazy"
                  className="h-48 sm:h-56 w-full object-cover"
                />
              ) : (
                <div
                  className="h-24 flex items-center justify-center"
                  style={{ background: "var(--theme-accent-light)" }}
                >
                  <PackagePlus className="h-9 w-9" style={{ color: "var(--theme-accent)" }} />
                </div>
              )}
              <div className="p-5 sm:p-6 flex flex-col flex-1">
                <div className="flex items-start justify-between gap-3">
                  <h3
                    className="text-2xl break-words min-w-0"
                    style={{
                      fontFamily: "var(--theme-font-heading)",
                      fontWeight: "var(--theme-heading-weight)",
                    }}
                  >
                    {deal.name}
                  </h3>
                  {saving > 0 && (
                    <span
                      className="text-xs font-medium px-2 py-1 shrink-0 rounded"
                      style={{
                        background: "var(--theme-accent-light)",
                        color: "var(--theme-accent)",
                      }}
                    >
                      Save PKR {saving.toLocaleString()}
                    </span>
                  )}
                </div>
                {deal.description && (
                  <p className="text-sm mt-2" style={{ color: "var(--theme-text-muted)" }}>
                    {deal.description}
                  </p>
                )}
                <p className="text-sm mt-3 mb-6" style={{ color: "var(--theme-text-muted)" }}>
                  {describeDeal(deal, items)}
                </p>
                <div className="flex items-center justify-between flex-wrap gap-3 mt-auto">
                  <div>
                    <span className="text-xl font-semibold">
                      PKR {Number(deal.price).toLocaleString()}
                    </span>
                    {saving > 0 && (
                      <span
                        className="block text-xs line-through"
                        style={{ color: "var(--theme-text-muted)" }}
                      >
                        PKR {dealRegularPrice(deal, items).toLocaleString()} separately
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    aria-label={`Add ${deal.name} to order${count ? `, ${count} already in cart` : ""}`}
                    onClick={() => onAdd(deal)}
                    className="min-h-11 px-4 py-2 inline-flex items-center gap-2 text-sm font-medium"
                    style={{
                      background: "var(--theme-accent)",
                      color: "var(--theme-on-accent)",
                      borderRadius: "var(--theme-button-radius)",
                    }}
                  >
                    {count ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                    {count ? `Add another (${count})` : "Add deal"}
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
      {deals.length > 1 && (
        <p
          className="text-xs mt-2 text-center"
          aria-live="polite"
          style={{ color: "var(--theme-text-muted)" }}
        >
          Deal {Math.min(active + 1, deals.length)} of {deals.length} · Swipe to explore
        </p>
      )}
    </section>
  );
}
