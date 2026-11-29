import type { CartItem } from "@/types/cart";
import { getVariantCartLineId } from "@/lib/product-selection";
import { guestCartMergeItemsSchema } from "@/lib/cart-validation";
import { z } from "zod";

export type StoredCartEntry = Omit<CartItem, "variant" | "imageSrc"> &
  Partial<Pick<CartItem, "variant" | "imageSrc">>;
export type StoredWishlistEntry = {
  id: string;
  title: string;
  slug?: string;
  price?: number;
  imageSrc?: string;
};
export type WishlistFeedback = {
  message: "Added to your wishlist" | "Removed from your wishlist";
  canViewWishlist: boolean;
};

const CART_KEY = "store-cart-items";
const CART_MERGE_KEY = "store-cart-merge-attempts";
const WISHLIST_KEY = "store-wishlist-items";
const WISHLIST_PENDING_OWNER_KEY = "store-wishlist-pending-owner";
const CHANGE_EVENT = "store-actions-changed";
const WISHLIST_FEEDBACK_EVENT = "store-wishlist-feedback";
const cartMergeAttemptSchema = z.object({ operationId: z.uuid().optional(), items: guestCartMergeItemsSchema.shape.items });
const LEGACY_CART_IMAGE =
  "https://images.unsplash.com/photo-1581655353564-df123a1eb820?auto=format&fit=crop&w=800&q=80";

function read<T>(key: string): T[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(value) ? (value as T[]) : [];
  } catch {
    return [];
  }
}

function publishChange() {
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function getCartItems() {
  return read<StoredCartEntry>(CART_KEY).map((item) => ({
    ...item,
    id: item.variantId && item.productId
      ? getVariantCartLineId(item.productId, item.variantId)
      : item.id,
    variant: item.variant ?? "Standard",
    imageSrc: item.imageSrc || LEGACY_CART_IMAGE,
  }));
}

export function getWishlistItems() {
  return read<StoredWishlistEntry>(WISHLIST_KEY).map((item) => ({
    ...item,
    price: Number(item.price ?? 0),
    imageSrc: item.imageSrc || LEGACY_CART_IMAGE,
  }));
}

export function saveCartItem(item: StoredCartEntry) {
  if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 100) {
    throw new Error("Cart quantity must be an integer from 1 to 100.");
  }
  const normalizedItem = {
    ...item,
    id: item.variantId && item.productId
      ? getVariantCartLineId(item.productId, item.variantId)
      : item.id,
    variant: item.variant ?? "Standard",
    imageSrc: item.imageSrc || LEGACY_CART_IMAGE,
  };
  const items = getCartItems();
  const existing = items.find((entry) => item.variantId
    ? entry.variantId === item.variantId
    : entry.id === normalizedItem.id);
  if (existing && existing.quantity + normalizedItem.quantity > 100) {
    throw new Error("A cart line cannot exceed 100 items.");
  }
  localStorage.setItem(
    CART_KEY,
    JSON.stringify(
      existing
        ? items.map((entry) =>
          (item.variantId ? entry.variantId === item.variantId : entry.id === normalizedItem.id)
            ? {
                ...entry,
                ...normalizedItem,
                quantity: entry.quantity + normalizedItem.quantity,
              }
            : entry,
          )
        : [...items, normalizedItem],
    ),
  );
  publishChange();
}

export function replaceCartItem(item: StoredCartEntry) {
  localStorage.setItem(CART_KEY, JSON.stringify(getCartItems().map((entry) => entry.id === item.id ? item : entry)));
  publishChange();
}

export function removeCartItemsByVariantIds(variantIds: readonly string[]) {
  if (!variantIds.length) return;
  const ids = new Set(variantIds);
  localStorage.setItem(CART_KEY, JSON.stringify(getCartItems().filter((item) => !item.variantId || !ids.has(item.variantId))));
  publishChange();
}

export function clearCartItems() {
  localStorage.setItem(CART_KEY, "[]");
  publishChange();
}

function readCartMergeAttempts() {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(CART_MERGE_KEY) ?? "{}");
    if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
    const parsed: Record<string, { operationId: string; items: { variantId: string; quantity: number; expectedQuantity: number }[] }> = {};
    let upgradedLegacyAttempt = false;
    for (const [userId, attempt] of Object.entries(value)) {
      const checked = cartMergeAttemptSchema.safeParse(attempt);
      if (checked.success) {
        const operationId = checked.data.operationId ?? crypto.randomUUID();
        if (!checked.data.operationId) upgradedLegacyAttempt = true;
        parsed[userId] = { operationId, items: checked.data.items };
      }
    }
    if (upgradedLegacyAttempt) localStorage.setItem(CART_MERGE_KEY, JSON.stringify(parsed));
    return parsed;
  } catch {
    return {};
  }
}

export function getCartMergeAttempt(userId: string) {
  return readCartMergeAttempts()[userId] ?? null;
}

export function saveCartMergeAttempt(userId: string, operationId: string, items: { variantId: string; quantity: number; expectedQuantity: number }[]) {
  const attempts = readCartMergeAttempts();
  if (items.length) attempts[userId] = { operationId, items };
  else delete attempts[userId];
  localStorage.setItem(CART_MERGE_KEY, JSON.stringify(attempts));
}

export function clearCartMergeAttempt(userId: string) {
  const attempts = readCartMergeAttempts();
  delete attempts[userId];
  localStorage.setItem(CART_MERGE_KEY, JSON.stringify(attempts));
}

export function removeCartMergeAttemptVariants(userId: string, variantIds: readonly string[]) {
  if (!variantIds.length) return;
  const attempts = readCartMergeAttempts();
  const attempt = attempts[userId];
  if (!attempt) return;
  const removed = new Set(variantIds);
  const remaining = attempt.items.filter((item) => !removed.has(item.variantId));
  if (remaining.length) attempts[userId] = { ...attempt, operationId: crypto.randomUUID(), items: remaining };
  else delete attempts[userId];
  localStorage.setItem(CART_MERGE_KEY, JSON.stringify(attempts));
}

export function setGuestCartVariantQuantity(variantId: string, quantity: number) {
  const items = getCartItems();
  const matching = items.filter((item) => item.variantId === variantId);
  if (!matching.length) return;
  const first = matching[0];
  const next = quantity > 0
    ? [...items.filter((item) => item.variantId !== variantId), { ...first, quantity }]
    : items.filter((item) => item.variantId !== variantId);
  localStorage.setItem(CART_KEY, JSON.stringify(next));
  publishChange();
}

export async function getValidatedProductVariantCartEntry(item: StoredCartEntry, quantity = item.quantity) {
  const productId = item.productId ?? item.id;
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100) {
    throw new Error("Cart quantity must be an integer from 1 to 100.");
  }
  const response = await fetch("/api/v1/cart/validate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ productId, ...(item.variantId ? { variantId: item.variantId } : {}), quantity }),
  });
  const result = await response.json().catch(() => null) as {
    error?: string;
    item?: { productId: string; productTitle: string; productSlug: string; variantId: string; sku: string | null; price: string; currency: string; variant: string; selectedOptions: { color?: string; size?: string }; stockQuantity: number; imageSrc: string | null };
  } | null;
  if (!response.ok || !result?.item) throw new Error(result?.error ?? "Could not verify this product option.");
  return {
    ...item,
    id: getVariantCartLineId(result.item.productId, result.item.variantId),
    productId: result.item.productId,
    variantId: result.item.variantId,
    sku: result.item.sku ?? undefined,
    currency: result.item.currency,
    price: Number(result.item.price),
    title: result.item.productTitle,
    slug: result.item.productSlug,
    variant: result.item.variant,
    selectedOptions: result.item.selectedOptions,
    stockQuantity: result.item.stockQuantity,
    imageSrc: result.item.imageSrc ?? item.imageSrc,
    isAvailable: true,
    availabilityMessage: undefined,
    quantity,
  } satisfies StoredCartEntry;
}

export async function validateAndSaveProductVariant(item: StoredCartEntry) {
  saveCartItem(await getValidatedProductVariantCartEntry(item));
}

export function updateCartItemQuantity(id: string, delta: number) {
  const items = getCartItems()
    .map((item) =>
      item.id === id ? { ...item, quantity: item.quantity + delta } : item,
    )
    .filter((item) => item.quantity > 0);

  localStorage.setItem(CART_KEY, JSON.stringify(items));
  publishChange();
}

export function removeCartItem(id: string) {
  localStorage.setItem(
    CART_KEY,
    JSON.stringify(getCartItems().filter((item) => item.id !== id)),
  );
  publishChange();
}

export function toggleWishlistItem(item: StoredWishlistEntry) {
  const items = getWishlistItems();
  const exists = items.some((entry) => entry.id === item.id);
  localStorage.setItem(
    WISHLIST_KEY,
    JSON.stringify(
      exists
        ? items.filter(
            (entry) =>
            entry.id !== item.id,
          )
        : [...items, item],
    ),
  );
  publishChange();
  return !exists;
}

export function publishWishlistFeedback(added: boolean) {
  const detail: WishlistFeedback = {
    message: added
      ? "Added to your wishlist"
      : "Removed from your wishlist",
    canViewWishlist: added,
  };
  window.dispatchEvent(
    new CustomEvent<WishlistFeedback>(WISHLIST_FEEDBACK_EVENT, { detail }),
  );
}

export function subscribeToWishlistFeedback(
  listener: (feedback: WishlistFeedback) => void,
) {
  const handleFeedback = (event: Event) => {
    listener((event as CustomEvent<WishlistFeedback>).detail);
  };

  window.addEventListener(WISHLIST_FEEDBACK_EVENT, handleFeedback);
  return () =>
    window.removeEventListener(WISHLIST_FEEDBACK_EVENT, handleFeedback);
}

export function removeWishlistItem(id: string) {
  localStorage.setItem(
    WISHLIST_KEY,
    JSON.stringify(getWishlistItems().filter((entry) => entry.id !== id)),
  );
  publishChange();
}

export function saveWishlistItems(items: StoredWishlistEntry[]) {
  localStorage.setItem(WISHLIST_KEY, JSON.stringify(items));
  publishChange();
}

export function getWishlistPendingOwner() {
  return localStorage.getItem(WISHLIST_PENDING_OWNER_KEY);
}

export function setWishlistPendingOwner(userId: string | null) {
  if (userId) localStorage.setItem(WISHLIST_PENDING_OWNER_KEY, userId);
  else localStorage.removeItem(WISHLIST_PENDING_OWNER_KEY);
}

export function subscribeToActionChanges(listener: () => void) {
  window.addEventListener(CHANGE_EVENT, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(CHANGE_EVENT, listener);
    window.removeEventListener("storage", listener);
  };
}
