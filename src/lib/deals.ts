import type { Item } from "@/hooks/useOfflineMenu";

export interface DealPart {
  menu_item_id: string;
  quantity: number;
}

// Old offline caches predate deals. Treat missing/malformed data as empty.
export function dealParts(value: unknown): DealPart[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (part): part is DealPart =>
      !!part &&
      typeof part === "object" &&
      typeof part.menu_item_id === "string" &&
      Number.isInteger(part.quantity) &&
      part.quantity > 0 &&
      part.quantity <= 20,
  );
}

export function describeDeal(deal: Pick<Item, "deal_items">, items: Item[]) {
  return dealParts(deal.deal_items)
    .map((part) => {
      const item = items.find((item) => item.id === part.menu_item_id);
      return `${part.quantity} × ${item?.name ?? "Removed item"}`;
    })
    .join(" · ");
}

export function isDealAvailable(deal: Item, items: Item[]) {
  const parts = dealParts(deal.deal_items);
  return (
    deal.is_available &&
    parts.length > 0 &&
    parts.every((part) =>
      items.some((item) => item.id === part.menu_item_id && !item.is_deal && item.is_available),
    )
  );
}

export function dealRegularPrice(deal: Item, items: Item[]) {
  return dealParts(deal.deal_items).reduce(
    (total, part) =>
      total +
      Number(items.find((item) => item.id === part.menu_item_id)?.price ?? 0) * part.quantity,
    0,
  );
}
