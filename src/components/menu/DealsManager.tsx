import { useMemo, useState } from "react";
import { Loader2, PackagePlus, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { ImageUploadField } from "@/components/ImageUploadField";
import { menuItemFormSchema, firstZodError } from "@/lib/validation";
import { dealParts, describeDeal, isDealAvailable } from "@/lib/deals";
import { deleteMenuImage } from "@/lib/uploadMenuImage";
import type { Item } from "@/hooks/useOfflineMenu";

interface Props {
  businessId: string;
  items: Item[];
  onChanged: () => Promise<void>;
}
const emptyForm = { name: "", description: "", price: "", image_url: "", available: true };

function dealErrorMessage(error: unknown, fallback: string) {
  if (error && typeof error === "object" && "message" in error && typeof error.message === "string") {
    const code = "code" in error ? error.code : undefined;
    if ((code === "42703" || code === "PGRST204") && /is_deal|deal_items/.test(error.message)) {
      return "Deals setup is not complete yet. Please contact support to enable saving deals.";
    }
    return error.message;
  }
  return fallback;
}

export function DealsManager({ businessId, items, onChanged }: Props) {
  const [editing, setEditing] = useState<string | null | undefined>(undefined);
  const [form, setForm] = useState(emptyForm);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const regularItems = items.filter((item) => !item.is_deal);
  const deals = items.filter((item) => item.is_deal);
  const regularTotal = useMemo(
    () =>
      regularItems.reduce(
        (total, item) => total + Number(item.price) * (quantities[item.id] || 0),
        0,
      ),
    [regularItems, quantities],
  );

  function discardPhoto() {
    const original = items.find((item) => item.id === editing)?.image_url;
    if (form.image_url && form.image_url !== original) void deleteMenuImage(form.image_url);
  }

  function changePhoto(url: string | null) {
    discardPhoto();
    setForm({ ...form, image_url: url ?? "" });
  }

  function open(deal?: Item) {
    if (editing !== undefined) discardPhoto();
    setEditing(deal?.id ?? null);
    setForm(
      deal
        ? {
            name: deal.name,
            description: deal.description ?? "",
            price: String(deal.price),
            image_url: deal.image_url ?? "",
            available: deal.is_available,
          }
        : emptyForm,
    );
    setQuantities(
      Object.fromEntries(
        dealParts(deal?.deal_items).map((part) => [part.menu_item_id, part.quantity]),
      ),
    );
    setSearch("");
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const parsed = menuItemFormSchema.safeParse({ ...form, category_id: "", is_featured: false });
    if (!parsed.success) return toast.error(firstZodError(parsed));
    const parts = Object.entries(quantities)
      .filter(([, quantity]) => quantity > 0)
      .map(([menu_item_id, quantity]) => ({ menu_item_id, quantity }));
    if (!parts.length || parts.length > 20)
      return toast.error("Select between 1 and 20 different menu items.");
    if (
      parts.some(
        (part) =>
          !Number.isInteger(part.quantity) ||
          part.quantity > 20 ||
          !regularItems.some((item) => item.id === part.menu_item_id),
      )
    ) {
      return toast.error(
        "Check deal contents: use existing items with quantities between 1 and 20.",
      );
    }
    setSaving(true);
    try {
      const payload = {
        business_id: businessId,
        name: parsed.data.name,
        description: parsed.data.description || null,
        price: Number(parsed.data.price),
        image_url: parsed.data.image_url || null,
        is_available: form.available,
        is_deal: true,
        deal_items: parts,
        category_id: null,
      };
      const { error } = editing
        ? await supabase
            .from("menu_items")
            .update(payload)
            .eq("id", editing)
            .eq("business_id", businessId)
        : await supabase.from("menu_items").insert(payload);
      if (error) throw error;
      const previousPhoto = items.find((item) => item.id === editing)?.image_url;
      if (previousPhoto && previousPhoto !== form.image_url) void deleteMenuImage(previousPhoto);
      setEditing(undefined);
      toast.success(editing ? "Deal updated" : "Deal added");
      await onChanged();
    } catch (error) {
      toast.error(dealErrorMessage(error, "Could not save this deal. Please try again."));
    } finally {
      setSaving(false);
    }
  }

  async function toggle(deal: Item) {
    setBusyId(deal.id);
    try {
      const { error } = await supabase
        .from("menu_items")
        .update({ is_available: !deal.is_available })
        .eq("id", deal.id)
        .eq("business_id", businessId);
      if (error) throw error;
      await onChanged();
    } catch (error) {
      toast.error(dealErrorMessage(error, "Could not update availability. Please try again."));
    } finally {
      setBusyId(null);
    }
  }

  async function remove(deal: Item) {
    if (!confirm(`Delete deal "${deal.name}"? Existing orders will keep their contents.`)) return;
    setBusyId(deal.id);
    try {
      const { error } = await supabase
        .from("menu_items")
        .delete()
        .eq("id", deal.id)
        .eq("business_id", businessId);
      if (error) throw error;
      await deleteMenuImage(deal.image_url);
      if (editing === deal.id) setEditing(undefined);
      await onChanged();
      toast.success("Deal deleted");
    } catch (error) {
      toast.error(dealErrorMessage(error, "Could not delete this deal. Please try again."));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl">Combo deals</h2>
          <p className="text-sm text-muted-foreground mt-1">
            Bundle existing items at one price. Available deals appear at the top of your customer
            menu.
          </p>
        </div>
        <Button onClick={() => open()} disabled={saving || !regularItems.length}>
          <Plus className="mr-2 h-4 w-4" />
          Add Deal
        </Button>
      </div>
      {!regularItems.length && (
        <p className="rounded-lg border border-dashed p-6 text-muted-foreground">
          Add regular menu items first, then combine them into deals here.
        </p>
      )}
      {editing !== undefined && (
        <form
          onSubmit={save}
          className="rounded-xl border bg-card p-4 sm:p-6 space-y-6"
          aria-label={editing ? "Edit deal" : "Add deal"}
        >
          <div className="flex items-center justify-between gap-3">
            <h3 className="font-display text-xl">{editing ? "Edit deal" : "Build a deal"}</h3>
            <Button
              type="button"
              variant="ghost"
              disabled={saving}
              onClick={() => {
                discardPhoto();
                setEditing(undefined);
              }}
            >
              Cancel
            </Button>
          </div>
          <fieldset disabled={saving} className="grid md:grid-cols-2 gap-6 min-w-0">
            <div className="space-y-4 min-w-0">
              <div>
                <Label htmlFor="deal-name">Deal name</Label>
                <Input
                  id="deal-name"
                  required
                  maxLength={100}
                  value={form.name}
                  placeholder="e.g. Burger Duo"
                  onChange={(event) => setForm({ ...form, name: event.target.value })}
                />
              </div>
              <div>
                <Label htmlFor="deal-description">Description</Label>
                <Textarea
                  id="deal-description"
                  maxLength={500}
                  value={form.description}
                  placeholder="What makes this combo special?"
                  onChange={(event) => setForm({ ...form, description: event.target.value })}
                />
              </div>
              <div>
                <Label>Deal photo</Label>
                <div className="mt-2">
                  <ImageUploadField
                    businessId={businessId}
                    deferDeletion
                    value={form.image_url || null}
                    onChange={changePhoto}
                  />
                </div>
              </div>
              <div>
                <Label htmlFor="deal-price">Combo price (PKR)</Label>
                <Input
                  id="deal-price"
                  required
                  type="number"
                  min="0.01"
                  max="1000000"
                  step="0.01"
                  value={form.price}
                  onChange={(event) => setForm({ ...form, price: event.target.value })}
                />
              </div>
              <div className="flex items-center gap-3">
                <Switch
                  id="deal-available"
                  checked={form.available}
                  onCheckedChange={(available) => setForm({ ...form, available })}
                />
                <Label htmlFor="deal-available">Available to order</Label>
              </div>
            </div>
            <div className="min-w-0">
              <h4 className="font-semibold mb-1">What's included</h4>
              <p className="text-sm text-muted-foreground mb-3">
                Choose quantities per combo. Hidden or deleted items make a deal unavailable.
              </p>
              <Input
                aria-label="Find items for deal"
                placeholder="Find a menu item…"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
              <div className="max-h-80 overflow-auto divide-y mt-3">
                {regularItems
                  .filter((item) => item.name.toLowerCase().includes(search.toLowerCase()))
                  .map((item) => (
                    <div key={item.id} className="flex items-center justify-between gap-3 py-3">
                      <Label htmlFor={`deal-qty-${item.id}`} className="min-w-0">
                        <span className="block">{item.name}</span>
                        <span className="text-xs text-muted-foreground">
                          PKR {Number(item.price).toLocaleString()}
                          {!item.is_available ? " · Hidden" : ""}
                        </span>
                      </Label>
                      <Input
                        id={`deal-qty-${item.id}`}
                        className="w-20 shrink-0"
                        type="number"
                        min="0"
                        max="20"
                        step="1"
                        value={quantities[item.id] ?? 0}
                        onChange={(event) =>
                          setQuantities({ ...quantities, [item.id]: Number(event.target.value) })
                        }
                      />
                    </div>
                  ))}
              </div>
              <div className="bg-muted rounded-lg p-4 mt-4 space-y-1">
                <p className="text-sm">
                  Bought separately: <strong>PKR {regularTotal.toLocaleString()}</strong>
                </p>
                {Number(form.price) > 0 && regularTotal > Number(form.price) && (
                  <p className="text-sm">
                    Customer saves PKR {(regularTotal - Number(form.price)).toLocaleString()}
                  </p>
                )}
              </div>
            </div>
          </fieldset>
          <Button type="submit" disabled={saving}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save Deal
          </Button>
        </form>
      )}
      <div className="divide-y">
        {deals.map((deal) => (
          <article key={deal.id} className="flex flex-wrap items-center gap-4 py-5">
            <div className="h-20 w-20 shrink-0 rounded-lg overflow-hidden bg-muted flex items-center justify-center">
              {deal.image_url ? (
                <img src={deal.image_url} alt="" className="h-full w-full object-cover" />
              ) : (
                <PackagePlus className="h-7 w-7 text-muted-foreground" />
              )}
            </div>
            <div className="flex-1 min-w-40">
              <h3 className="font-semibold">{deal.name}</h3>
              <p className="text-sm text-muted-foreground mt-1">{describeDeal(deal, items)}</p>
              <p className="font-semibold mt-1">PKR {Number(deal.price).toLocaleString()}</p>
              {deal.is_available && !isDealAvailable(deal, items) && (
                <p className="text-sm text-destructive mt-1">Unavailable: check included items.</p>
              )}
            </div>
            <div className="flex items-center gap-3">
              <Switch
                aria-label={`Availability of ${deal.name}`}
                checked={deal.is_available}
                disabled={busyId === deal.id || saving}
                onCheckedChange={() => void toggle(deal)}
              />
              <Button
                variant="outline"
                disabled={saving || busyId === deal.id}
                onClick={() => open(deal)}
              >
                Edit
              </Button>
              <Button
                variant="ghost"
                size="icon"
                disabled={saving || busyId === deal.id}
                aria-label={`Delete ${deal.name}`}
                onClick={() => void remove(deal)}
              >
                <Trash2 className="w-4 h-4 text-destructive" />
              </Button>
            </div>
          </article>
        ))}
        {!deals.length && editing === undefined && regularItems.length > 0 && (
          <div className="py-10 text-center">
            <PackagePlus className="h-9 w-9 mx-auto mb-3 text-muted-foreground" />
            <h3 className="font-display text-xl">Better together</h3>
            <p className="text-muted-foreground mt-2 mb-4">
              Create your first combo from the items already on your menu.
            </p>
            <Button onClick={() => open()}>Create your first deal</Button>
          </div>
        )}
      </div>
    </div>
  );
}
