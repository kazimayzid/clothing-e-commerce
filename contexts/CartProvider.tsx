"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import {
  cartErrorResponseSchema,
  cartMergeResponseSchema,
  cartResponseSchema,
} from "@/lib/cart-contract";
import {
  clearCartItems,
  clearCartMergeAttempt,
  getCartMergeAttempt,
  getCartItems,
  getValidatedProductVariantCartEntry,
  removeCartItem,
  removeCartItemsByVariantIds,
  removeCartMergeAttemptVariants,
  replaceCartItem,
  saveCartItem,
  saveCartMergeAttempt,
  setGuestCartVariantQuantity,
  subscribeToActionChanges,
  type StoredCartEntry,
} from "@/contexts/actionStorage";
import { authClient } from "@/lib/auth-client";
import { CartContext, type CartSource } from "@/contexts/cartContext";
import type { CartItem } from "@/types/cart";
import type { CartAddResult } from "@/lib/cart-add-policy";
import { resolveCartAddResult } from "@/lib/cart-add-policy";
import { couponQuoteResponseSchema, type CouponQuote } from "@/lib/coupon-contract";

class CartClientError extends Error {
  constructor(message: string, readonly code?: string, readonly status?: number) {
    super(message);
    this.name = "CartClientError";
  }
}

const EMPTY_CART_ITEMS: CartItem[] = [];
const APPLIED_COUPON_KEY = "store-applied-coupon-code";

async function readBody(response: Response) {
  const body: unknown = await response.json().catch(() => null);
  return body;
}

async function requestCartResult(path: string, init?: RequestInit) {
  const response = await fetch(path, {
    ...init,
    credentials: "same-origin",
    cache: "no-store",
    headers: { ...(init?.body ? { "Content-Type": "application/json" } : {}), ...init?.headers },
  });
  const body = await readBody(response);
  if (!response.ok) {
    const parsedError = cartErrorResponseSchema.safeParse(body);
    throw new CartClientError(
      parsedError.success ? parsedError.data.error : "Could not complete the cart request.",
      parsedError.success ? parsedError.data.code : undefined,
      response.status,
    );
  }
  const parsed = cartResponseSchema.safeParse(body);
  if (!parsed.success) throw new CartClientError("The cart service returned an invalid response.");
  return { cart: parsed.data.cart, addResult: parsed.data.addResult ?? "added" };
}

async function requestCart(path: string, init?: RequestInit) {
  return (await requestCartResult(path, init)).cart;
}

function parseCouponError(body: unknown, fallback: string) {
  return typeof body === "object" && body !== null && "error" in body && typeof body.error === "string" ? body.error : fallback;
}

async function requestCouponQuote(code: string, source: CartSource, items: CartItem[], signal?: AbortSignal): Promise<CouponQuote> {
  if (source === "guest") {
    const sessionResponse = await fetch("/api/v1/guest-checkout/session", { method: "POST", credentials: "same-origin", cache: "no-store", signal });
    const sessionBody: unknown = await readBody(sessionResponse);
    if (!sessionResponse.ok) throw new CartClientError(parseCouponError(sessionBody, "Could not start secure guest checkout."), "GUEST_SESSION_REQUIRED", sessionResponse.status);
  }
  const response = await fetch("/api/v1/coupons/validate", {
    method: "POST", credentials: "same-origin", cache: "no-store", signal,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code, ...(source === "guest" ? { items: items.filter((item) => item.variantId).map(({ variantId, quantity }) => ({ variantId, quantity })) } : {}) }),
  });
  const body: unknown = await readBody(response);
  if (!response.ok) throw new CartClientError(parseCouponError(body, "Could not validate this coupon."), undefined, response.status);
  const parsed = couponQuoteResponseSchema.safeParse(body);
  if (!parsed.success) throw new CartClientError("The coupon service returned an invalid response.");
  if (!parsed.data.valid) throw new CartClientError(parsed.data.message ?? "This coupon cannot be applied to your cart.", parsed.data.errorCode);
  return parsed.data;
}

async function requestMerge(operationId: string, items: { variantId: string; quantity: number; expectedQuantity: number }[]) {
  const response = await fetch("/api/v1/cart/merge", {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ operationId, items }),
  });
  const body = await readBody(response);
  if (!response.ok) {
    const parsedError = cartErrorResponseSchema.safeParse(body);
    throw new CartClientError(parsedError.success ? parsedError.data.error : "Could not merge the guest cart.", parsedError.success ? parsedError.data.code : undefined, response.status);
  }
  const parsed = cartMergeResponseSchema.safeParse(body);
  if (!parsed.success) throw new CartClientError("The cart merge service returned an invalid response.");
  return parsed.data;
}

function markUnavailable(item: StoredCartEntry, reason: string): CartItem {
  return {
    ...item,
    variant: item.variant ?? "Standard",
    imageSrc: item.imageSrc ?? "",
    isAvailable: false,
    availabilityMessage: reason,
  };
}

function itemWithGuestIdentity(item: StoredCartEntry): CartItem {
  return {
    ...item,
    variant: item.variant ?? "Standard",
    imageSrc: item.imageSrc ?? "",
    isAvailable: false,
    availabilityMessage: item.variantId
      ? "This guest item needs review before it can be added to your account cart."
      : "This saved item has no variant selection. Choose its options from the product page.",
  };
}

async function validateGuestItems(items: StoredCartEntry[]) {
  return Promise.all(items.map(async (item) => {
    if (!item.variantId || !item.productId) return itemWithGuestIdentity(item);
    try {
      const validated = await getValidatedProductVariantCartEntry(item, item.quantity);
      replaceCartItem(validated);
      return {
        ...validated,
        variant: validated.variant ?? "Standard",
        imageSrc: validated.imageSrc ?? "",
      } satisfies CartItem;
    } catch (error) {
      return markUnavailable(item, error instanceof Error ? error.message : "This product option is unavailable.");
    }
  }));
}

export default function CartProvider({ children }: { children: ReactNode }) {
  const sessionState = authClient.useSession();
  const userId = sessionState.data?.user?.id ?? null;
  const [items, setItems] = useState<CartItem[]>([]);
  const [pendingGuestItems, setPendingGuestItems] = useState<CartItem[]>([]);
  const [source, setSource] = useState<CartSource>("loading");
  const [isLoading, setIsLoading] = useState(true);
  const [resolvedSessionUserId, setResolvedSessionUserId] = useState<string | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [couponCode, setCouponCode] = useState<string | null>(null);
  const [couponQuote, setCouponQuote] = useState<CouponQuote | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [couponLoading, setCouponLoading] = useState(false);
  const requestSequence = useRef(0);
  const inFlightAdds = useRef(new Map<string, Promise<CartAddResult>>());

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const savedCode = window.sessionStorage.getItem(APPLIED_COUPON_KEY);
        if (savedCode) setCouponCode(savedCode);
      } catch { /* Coupon state still works for the current route session. */ }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const refresh = useCallback(async () => {
    if (source === "database") {
      const cart = await requestCart("/api/v1/cart");
      setItems(cart.items);
      setError(null);
      return;
    }
    if (source === "guest") {
      const guestItems = getCartItems();
      const validated = await validateGuestItems(guestItems);
      setItems(validated);
      setError(null);
    }
  }, [source]);

  const applyCoupon = useCallback(async (rawCode: string) => {
    const code = rawCode.trim().toUpperCase();
    if (!code || couponLoading) return;
    setCouponLoading(true);
    setCouponError(null);
    try {
      const quote = await requestCouponQuote(code, source, items);
      setCouponCode(quote.code);
      try { window.sessionStorage.setItem(APPLIED_COUPON_KEY, quote.code); } catch { /* Keep the applied coupon in provider state. */ }
      setCouponQuote(quote);
      setCouponError(null);
    } catch (applyError) {
      const message = applyError instanceof Error ? applyError.message : "Could not apply this coupon.";
      setCouponError(message);
      throw applyError;
    } finally {
      setCouponLoading(false);
    }
  }, [couponLoading, items, source]);

  const removeCoupon = useCallback(async () => {
    setCouponLoading(true);
    try {
      const response = await fetch("/api/v1/coupons/remove", { method: "DELETE", credentials: "same-origin", cache: "no-store" });
      if (!response.ok) throw new Error("Could not remove the applied coupon.");
      setCouponCode(null);
      try { window.sessionStorage.removeItem(APPLIED_COUPON_KEY); } catch { /* The provider state has already been cleared. */ }
      setCouponQuote(null);
      setCouponError(null);
    } finally {
      setCouponLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!couponCode || source === "loading" || source === "blocked" || source === "error" || isLoading) return;
    const controller = new AbortController();
    void requestCouponQuote(couponCode, source, items, controller.signal).then((quote) => {
      setCouponQuote(quote);
      setCouponError(null);
    }).catch((refreshError: unknown) => {
      if (controller.signal.aborted) return;
      setCouponQuote(null);
      setCouponError(refreshError instanceof Error ? refreshError.message : "Coupon eligibility changed. Apply the code again.");
    });
    return () => controller.abort();
  }, [couponCode, isLoading, items, source]);

  useEffect(() => {
    if (sessionState.isPending) {
      return;
    }

    const sequence = ++requestSequence.current;
    let cancelled = false;
    const stillCurrent = () => !cancelled && requestSequence.current === sequence;

    async function loadGuestCart() {
      const guestItems = getCartItems();
      const checked = await validateGuestItems(guestItems);
      if (!stillCurrent()) return;
      setItems(checked);
      setPendingGuestItems([]);
      setResolvedSessionUserId(userId);
      setSource("guest");
      setError(null);
      setIsLoading(false);
    }

    async function loadRegisteredCart() {
      setItems([]);
      setPendingGuestItems([]);
      setSource("loading");
      setIsLoading(true);
      setError(null);
      try {
        const cart = await requestCart("/api/v1/cart");
        if (!stillCurrent()) return;
        setResolvedSessionUserId(userId);
        setSource("database");
        const guestEntries = getCartItems();
        const groups = new Map<string, { item: StoredCartEntry; quantity: number }>();
        const pending = new Map<string, CartItem>();

        for (const entry of guestEntries) {
          if (!entry.variantId || !entry.productId || !Number.isInteger(entry.quantity) || entry.quantity < 1) {
            const pendingItem = itemWithGuestIdentity(entry);
            pending.set(`${entry.id}:${pending.size}`, pendingItem);
            continue;
          }
          const existing = groups.get(entry.variantId);
          if (existing) {
            existing.quantity += entry.quantity;
            // Duplicate legacy entries are combined before server validation.
          } else {
            groups.set(entry.variantId, { item: entry, quantity: entry.quantity });
          }
        }

        const databaseQuantityByVariant = new Map(cart.items.flatMap((item) => item.variantId ? [[item.variantId, item.quantity] as const] : []));
        const freshMergeInputs: { variantId: string; quantity: number; expectedQuantity: number }[] = [];
        for (const [variantId, group] of groups) {
          if (group.quantity > 100) {
            pending.set(variantId, markUnavailable(group.item, "This guest cart line exceeds 100 items. Reduce it before merging."));
            continue;
          }
          freshMergeInputs.push({
            variantId,
            quantity: group.quantity,
            expectedQuantity: databaseQuantityByVariant.get(variantId) ?? 0,
          });
        }

        const savedAttempt = getCartMergeAttempt(userId!);
        const mergeInputs = savedAttempt?.items ?? freshMergeInputs;
        if (!mergeInputs.length) {
          setItems(cart.items);
          setPendingGuestItems([...pending.values()]);
          setIsLoading(false);
          return;
        }

        try {
          // Persist the exact baseline and delta before the request. If the
          // response is lost, a reload retries this same idempotent payload.
          const operationId = savedAttempt?.operationId ?? crypto.randomUUID();
          saveCartMergeAttempt(userId!, operationId, mergeInputs);
          const merged = await requestMerge(operationId, mergeInputs);
          if (!stillCurrent()) return;
          const resultByVariant = new Map(merged.results.map((result) => [result.variantId, result]));
          clearCartMergeAttempt(userId!);
          const clearedVariantIds: string[] = [];
          for (const mergeInput of mergeInputs) {
            const { variantId } = mergeInput;
            const group = groups.get(variantId);
            if (!group) continue;
            const result = resultByVariant.get(variantId);
            if (result?.state === "merged" || result?.state === "unchanged") {
              const remainingGuestQuantity = Math.max(0, group.quantity - result.addedQuantity);
              if (remainingGuestQuantity > 0) {
                setGuestCartVariantQuantity(variantId, remainingGuestQuantity);
                pending.set(variantId, markUnavailable({ ...group.item, quantity: remainingGuestQuantity }, result.reason ?? "Some quantity could not be added and remains saved in this browser."));
              } else {
                clearedVariantIds.push(variantId);
              }
            } else if (result) {
              pending.set(variantId, markUnavailable(group.item, result.reason ?? "This item could not be merged."));
            }
          }
          removeCartItemsByVariantIds(clearedVariantIds);
          setItems(merged.cart.items);
          setPendingGuestItems([...pending.values()]);
          if (merged.totals.unavailable + merged.totals.rejected > 0 || pending.size > 0) {
            toast.warning(`Guest cart: ${merged.totals.merged} added, ${merged.totals.adjusted} adjusted, ${merged.totals.unavailable} unavailable, ${merged.totals.rejected} could not merge. Review the saved items below.`);
          } else if (merged.totals.merged > 0) {
            toast.success("Your guest cart was added to your account.");
          }
        } catch (mergeError) {
          if (!stillCurrent()) return;
          for (const [variantId, group] of groups) {
            pending.set(variantId, markUnavailable(group.item, mergeError instanceof Error ? mergeError.message : "Could not merge this item. Your guest cart is still saved."));
          }
          setItems(cart.items);
          setPendingGuestItems([...pending.values()]);
          toast.error("Your account cart loaded, but the guest cart could not be merged. The guest items are still saved here.");
        }
        setSource("database");
        setIsLoading(false);
      } catch (loadError) {
        if (!stillCurrent()) return;
        const cartError = loadError instanceof CartClientError ? loadError : null;
        if (cartError?.code === "CUSTOMER_ACCESS_REQUIRED" || cartError?.code === "UNAUTHENTICATED") {
          await loadGuestCart();
          return;
        }
        setSource(cartError?.code === "CUSTOMER_BLOCKED" || cartError?.code === "ACCOUNT_INACTIVE" ? "blocked" : "error");
        setResolvedSessionUserId(userId);
        setItems([]);
        setError(loadError instanceof Error ? loadError.message : "Could not load your cart.");
        setIsLoading(false);
      }
    }

    if (userId) void loadRegisteredCart();
    else void loadGuestCart().catch((loadError: unknown) => {
      if (!stillCurrent()) return;
      setResolvedSessionUserId(userId);
      setSource("error");
      setError(loadError instanceof Error ? loadError.message : "Could not load your cart.");
      setIsLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [sessionState.isPending, userId]);

  useEffect(() => {
    if (source !== "guest") return;
    return subscribeToActionChanges(() => setItems(getCartItems()));
  }, [source]);

  useEffect(() => {
    if (source !== "database") return;
    const onFocus = () => { void refresh().catch((refreshError: unknown) => setError(refreshError instanceof Error ? refreshError.message : "Could not refresh your cart.")); };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [source, refresh]);

  const addItem = useCallback(async (item: CartItem): Promise<CartAddResult> => {
    if (resolvedSessionUserId !== userId || sessionState.isPending) throw new Error("Your cart is still loading.");
    if (source === "loading") throw new Error("Your cart is still loading.");
    if (source === "blocked") throw new Error(error ?? "This account cannot use the cart.");
    if (source === "error") throw new Error(error ?? "Your cart is unavailable.");

    let normalized: StoredCartEntry = item;
    if (!normalized.variantId) normalized = await getValidatedProductVariantCartEntry(normalized, normalized.quantity);
    const variantId = normalized.variantId;
    if (!variantId) throw new Error("Choose a product option before adding it to your cart.");

    const activeAdd = inFlightAdds.current.get(variantId);
    if (activeAdd) {
      await activeAdd;
      return "already-added";
    }

    const operation = (async (): Promise<CartAddResult> => {
      if (source === "database") {
        const result = await requestCartResult("/api/v1/cart", {
          method: "POST",
          body: JSON.stringify({ variantId, quantity: normalized.quantity }),
        });
        setItems(result.cart.items);
        setError(null);
        return result.addResult;
      }

      for (let attempt = 0; attempt < 3; attempt += 1) {
        const before = getCartItems().find((entry) => entry.variantId === variantId);
        if (before && resolveCartAddResult(before.variantId, variantId) === "already-added") {
          const validated = await getValidatedProductVariantCartEntry(before, before.quantity);
          const latest = getCartItems().find((entry) => entry.variantId === variantId);
          if (latest?.quantity !== before.quantity) continue;
          if (!latest) continue;
          replaceCartItem(validated);
          setItems(getCartItems());
          return "already-added";
        }
        const validated = await getValidatedProductVariantCartEntry(normalized, normalized.quantity);
        const latest = getCartItems().find((entry) => entry.variantId === variantId);
        if (resolveCartAddResult(latest?.variantId, variantId) === "already-added") {
          continue;
        }
        saveCartItem(validated);
        setItems(getCartItems());
        return "added";
      }
      throw new Error("The guest cart changed in another tab. Refresh and try again.");
    })();

    inFlightAdds.current.set(variantId, operation);
    try {
      return await operation;
    } finally {
      inFlightAdds.current.delete(variantId);
    }
  }, [error, resolvedSessionUserId, sessionState.isPending, source, userId]);

  const removeItem = useCallback(async (id: string) => {
    if (resolvedSessionUserId !== userId || sessionState.isPending) throw new Error("Your cart is still loading.");
    const item = items.find((entry) => entry.id === id);
    if (!item) return;
    if (source === "database") {
      if (!item.variantId) throw new Error("This cart item has no variant identity.");
      const cart = await requestCart(`/api/v1/cart/items/${encodeURIComponent(item.variantId)}`, { method: "DELETE" });
      setItems(cart.items);
      return;
    }
    if (source !== "guest") throw new Error(error ?? "Your cart is unavailable.");
    removeCartItem(id);
    setItems(getCartItems());
  }, [error, items, resolvedSessionUserId, sessionState.isPending, source, userId]);

  const changeQuantity = useCallback(async (id: string, delta: number) => {
    if (resolvedSessionUserId !== userId || sessionState.isPending) throw new Error("Your cart is still loading.");
    const item = items.find((entry) => entry.id === id);
    if (!item) return;
    const nextQuantity = item.quantity + delta;
    if (nextQuantity <= 0) {
      await removeItem(id);
      return;
    }
    if (source === "database") {
      if (!item.variantId) throw new Error("This cart item has no variant identity and cannot be updated.");
      const cart = await requestCart(`/api/v1/cart/items/${encodeURIComponent(item.variantId)}`, {
        method: "PATCH",
        body: JSON.stringify({ quantity: nextQuantity }),
      });
      setItems(cart.items);
      return;
    }
    if (source !== "guest") throw new Error(error ?? "Your cart is unavailable.");
    if (delta < 0) {
      const latest = getCartItems().find((entry) => entry.id === id);
      if (!latest) return;
      replaceCartItem({ ...latest, quantity: Math.max(1, latest.quantity + delta) });
      setItems(getCartItems());
      return;
    }
    if (!item.variantId) throw new Error("Choose a product option from its product page before increasing this legacy cart item.");
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const before = getCartItems().find((entry) => entry.id === id);
      if (!before) return;
      const target = before.quantity + delta;
      if (target > 100) throw new Error("A cart line cannot exceed 100 items.");
      const validated = await getValidatedProductVariantCartEntry(before, target);
      const latest = getCartItems().find((entry) => entry.id === id);
      if (latest?.quantity !== before.quantity) continue;
      replaceCartItem(validated);
      setItems(getCartItems());
      return;
    }
    throw new Error("The guest cart changed in another tab. Refresh and try again.");
  }, [error, items, removeItem, resolvedSessionUserId, sessionState.isPending, source, userId]);

  const removePendingGuestItem = useCallback((id: string) => {
    const pending = pendingGuestItems.find((entry) => entry.id === id);
    if (pending?.variantId && userId) {
      removeCartMergeAttemptVariants(userId, [pending.variantId]);
    }
    removeCartItem(id);
    setPendingGuestItems((current) => current.filter((entry) => entry.id !== id));
  }, [pendingGuestItems, userId]);

  const clearCart = useCallback(async () => {
    if (resolvedSessionUserId !== userId || sessionState.isPending) throw new Error("Your cart is still loading.");
    if (source === "database") {
      const cart = await requestCart("/api/v1/cart", { method: "DELETE" });
      setItems(cart.items);
      return;
    }
    if (source !== "guest") throw new Error(error ?? "Your cart is unavailable.");
    clearCartItems();
    setItems([]);
  }, [error, resolvedSessionUserId, sessionState.isPending, source, userId]);

  const sessionResolved = !sessionState.isPending && resolvedSessionUserId === userId;
  const visibleItems = sessionResolved ? items : EMPTY_CART_ITEMS;
  const visiblePendingGuestItems = sessionResolved ? pendingGuestItems : EMPTY_CART_ITEMS;
  const visibleSource: CartSource = sessionResolved ? source : "loading";
  const visibleError = sessionResolved ? error : null;

  const value = useMemo(() => ({
    items: visibleItems,
    pendingGuestItems: visiblePendingGuestItems,
    source: visibleSource,
    isLoading: isLoading || !sessionResolved,
    error: visibleError,
    couponCode,
    couponQuote,
    couponError,
    couponLoading,
    applyCoupon,
    removeCoupon,
    addItem,
    changeQuantity,
    removeItem,
    removePendingGuestItem,
    clearCart,
    refresh,
  }), [visibleItems, visiblePendingGuestItems, visibleSource, isLoading, sessionResolved, visibleError, couponCode, couponQuote, couponError, couponLoading, applyCoupon, removeCoupon, addItem, changeQuantity, removeItem, removePendingGuestItem, clearCart, refresh]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}
