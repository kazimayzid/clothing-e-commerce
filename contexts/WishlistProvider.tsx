"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { authClient } from "@/lib/auth-client";
import { WishlistContext, type WishlistEntry, type WishlistSource } from "@/contexts/wishlistContext";
import {
  getWishlistItems,
  getWishlistPendingOwner,
  removeWishlistItem,
  saveWishlistItems,
  setWishlistPendingOwner,
  subscribeToActionChanges,
  toggleWishlistItem,
  type StoredWishlistEntry,
} from "@/contexts/actionStorage";
import {
  wishlistApiErrorSchema,
  wishlistMergeResponseSchema,
  wishlistResponseSchema,
} from "@/lib/wishlist-contract";
import { canRetryWishlistMergeForAccount, deduplicateWishlistItemsById, mergeWishlistDisplayItems } from "@/lib/wishlist-validation";

const EMPTY: WishlistEntry[] = [];

class WishlistClientError extends Error {
  constructor(message: string, readonly code?: string) { super(message); }
}

async function parseResponse(response: Response) {
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const parsed = wishlistApiErrorSchema.safeParse(body);
    throw new WishlistClientError(parsed.success ? parsed.data.error : "Could not complete the wishlist request.", parsed.success ? parsed.data.code : undefined);
  }
  return body;
}

async function getDatabaseWishlist() {
  const response = await fetch("/api/v1/wishlist", { credentials: "same-origin", cache: "no-store" });
  const parsed = wishlistResponseSchema.safeParse(await parseResponse(response));
  if (!parsed.success) throw new WishlistClientError("The wishlist service returned an invalid response.");
  return parsed.data.wishlist.items;
}

export default function WishlistProvider({ children }: { children: ReactNode }) {
  const sessionState = authClient.useSession();
  const userId = sessionState.data?.user?.id ?? null;
  const [items, setItems] = useState<WishlistEntry[]>([]);
  const [source, setSource] = useState<WishlistSource>("loading");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [resolvedUserId, setResolvedUserId] = useState<string | null | undefined>(undefined);
  const [pendingGuestItems, setPendingGuestItems] = useState<StoredWishlistEntry[]>([]);
  const requestSequence = useRef(0);

  useEffect(() => {
    if (sessionState.isPending) return;
    const sequence = ++requestSequence.current;
    let cancelled = false;
    const current = () => !cancelled && requestSequence.current === sequence;

    async function loadGuest() {
      const guest = getWishlistItems();
      if (!current()) return;
      setResolvedUserId(userId);
      setItems(guest.map((item) => ({ ...item, isAvailable: true })));
      setPendingGuestItems([]);
      setSource("guest");
      setError(null);
      setIsLoading(false);
    }

    async function loadCustomer(customerUserId: string) {
      setItems([]);
      setPendingGuestItems([]);
      setSource("loading");
      setIsLoading(true);
      setError(null);
      try {
        let databaseItems = await getDatabaseWishlist();
        let mergeErrorMessage: string | null = null;
        let unavailableProductIds: string[] = [];
        if (!current()) return;
        setResolvedUserId(customerUserId);
        const guest = getWishlistItems();
        const pendingOwner = getWishlistPendingOwner();
        if (!canRetryWishlistMergeForAccount(pendingOwner, customerUserId)) {
          setPendingGuestItems([]);
          setItems(databaseItems);
          setSource("database");
          setError(null);
          return;
        }
        if (!guest.length && pendingOwner === customerUserId) setWishlistPendingOwner(null);
        if (guest.length) {
          // Bind the retry queue before sending the request so an account switch
          // cannot start a second merge for a different customer.
          setWishlistPendingOwner(customerUserId);
          try {
            const uniqueGuest = deduplicateWishlistItemsById(guest);
            const response = await fetch("/api/v1/wishlist/merge", {
              method: "POST",
              credentials: "same-origin",
              cache: "no-store",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ productIds: uniqueGuest.map(({ id }) => id), expectedUserId: customerUserId }),
            });
            const body = await parseResponse(response);
            const parsed = wishlistMergeResponseSchema.safeParse(body);
            if (!parsed.success) throw new WishlistClientError("The wishlist merge service returned an invalid response.");
            if (!current()) return;
            databaseItems = parsed.data.wishlist.items;
            unavailableProductIds = parsed.data.unavailableProductIds;
            const completed = new Set(parsed.data.mergedProductIds);
            const remaining = guest.filter(({ id }) => !completed.has(id));
            saveWishlistItems(remaining);
            setWishlistPendingOwner(remaining.length ? customerUserId : null);
            setPendingGuestItems(remaining);
            if (parsed.data.unavailableProductIds.length) toast.warning(`${parsed.data.unavailableProductIds.length} saved product(s) are unavailable and remain in this browser.`);
            else if (parsed.data.mergedProductIds.length) toast.success("Your guest wishlist was added to your account.");
          } catch (cause) {
            if (!current()) return;
            setWishlistPendingOwner(customerUserId);
            setPendingGuestItems(guest);
            mergeErrorMessage = cause instanceof Error ? cause.message : "Some guest items remain saved on this device because they could not be merged.";
            toast.error("Your guest wishlist could not be merged. The saved items are still on this device.");
          }
        }
        if (!getWishlistPendingOwner()) setItems(mergeWishlistDisplayItems(databaseItems, getWishlistItems(), unavailableProductIds));
        else setItems(mergeWishlistDisplayItems(databaseItems, getWishlistPendingOwner() === customerUserId ? getWishlistItems() : [], unavailableProductIds));
        setSource("database");
        setError(mergeErrorMessage);
      } catch (cause) {
        if (!current()) return;
        const wishlistError = cause instanceof WishlistClientError ? cause : null;
        if (wishlistError?.code === "CUSTOMER_ACCESS_REQUIRED" || wishlistError?.code === "UNAUTHENTICATED") {
          await loadGuest();
          return;
        }
        setResolvedUserId(customerUserId);
        setSource("error");
        setError(cause instanceof Error ? cause.message : "Could not load your wishlist.");
      } finally {
        if (current()) setIsLoading(false);
      }
    }

    if (userId) void loadCustomer(userId);
    else void loadGuest();
    return () => { cancelled = true; };
  }, [sessionState.isPending, userId]);

  useEffect(() => {
    if (source !== "guest") return;
    return subscribeToActionChanges(() => setItems(getWishlistItems().map((item) => ({ ...item, isAvailable: true }))));
  }, [source]);

  const refresh = useCallback(async () => {
    if ((source === "database" || source === "error") && userId && resolvedUserId === userId && !sessionState.isPending) {
      let databaseItems = await getDatabaseWishlist();
      let unavailableProductIds: string[] = [];
      const guest = getWishlistItems();
      const pendingOwner = getWishlistPendingOwner();

      if (guest.length && canRetryWishlistMergeForAccount(pendingOwner, userId)) {
        setWishlistPendingOwner(userId);
        try {
          const uniqueGuest = deduplicateWishlistItemsById(guest);
          const response = await fetch("/api/v1/wishlist/merge", {
            method: "POST",
            credentials: "same-origin",
            cache: "no-store",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ productIds: uniqueGuest.map(({ id }) => id), expectedUserId: userId }),
          });
          const body = await parseResponse(response);
          const parsed = wishlistMergeResponseSchema.safeParse(body);
          if (!parsed.success) throw new WishlistClientError("The wishlist merge service returned an invalid response.");
          databaseItems = parsed.data.wishlist.items;
          unavailableProductIds = parsed.data.unavailableProductIds;
          const mergedIds = new Set(parsed.data.mergedProductIds);
          const remaining = guest.filter(({ id }) => !mergedIds.has(id));
          saveWishlistItems(remaining);
          setWishlistPendingOwner(remaining.length ? userId : null);
          setPendingGuestItems(remaining);
        } catch (cause) {
          setWishlistPendingOwner(userId);
          setError(cause instanceof Error ? cause.message : "Your guest wishlist could not be synced. Retry to keep transferring it.");
          throw cause;
        }
      }

      const ownerAfterMerge = getWishlistPendingOwner();
      const guestForCurrentUser = !ownerAfterMerge || ownerAfterMerge === userId ? getWishlistItems() : [];
      setItems(mergeWishlistDisplayItems(databaseItems, guestForCurrentUser, unavailableProductIds));
      setSource("database");
      setError(unavailableProductIds.length ? `${unavailableProductIds.length} saved product(s) are unavailable and remain on this device.` : null);
    }
    else if (source === "guest") setItems(getWishlistItems().map((item) => ({ ...item, isAvailable: true })));
  }, [resolvedUserId, sessionState.isPending, source, userId]);

  const removeItem = useCallback(async (productId: string) => {
    if (source === "loading" || resolvedUserId !== userId || sessionState.isPending) throw new Error("Your wishlist is still loading.");
    if (source === "database") {
      const response = await fetch(`/api/v1/wishlist/${encodeURIComponent(productId)}`, { method: "DELETE", credentials: "same-origin", cache: "no-store" });
      const parsed = wishlistResponseSchema.safeParse(await parseResponse(response));
      if (!parsed.success) throw new Error("The wishlist service returned an invalid response.");
      setItems(mergeWishlistDisplayItems(parsed.data.wishlist.items, pendingGuestItems));
      return;
    }
    if (source !== "guest") throw new Error(error ?? "Your wishlist is unavailable.");
    removeWishlistItem(productId);
    setItems(getWishlistItems().map((item) => ({ ...item, isAvailable: true })));
  }, [error, pendingGuestItems, resolvedUserId, sessionState.isPending, source, userId]);

  const toggleItem = useCallback(async (item: StoredWishlistEntry) => {
    const exists = items.some((entry) => (entry.productId ?? entry.id) === item.id);
    if (exists) {
      await removeItem(item.id);
      return false;
    }
    if (source === "database") {
      if (resolvedUserId !== userId || sessionState.isPending) throw new Error("Your wishlist is still loading.");
      const response = await fetch("/api/v1/wishlist", {
        method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ productId: item.id }),
      });
      const parsed = wishlistResponseSchema.safeParse(await parseResponse(response));
      if (!parsed.success) throw new Error("The wishlist service returned an invalid response.");
      setItems(mergeWishlistDisplayItems(parsed.data.wishlist.items, pendingGuestItems));
      return true;
    }
    if (source !== "guest") throw new Error(error ?? "Your wishlist is unavailable.");
    const added = toggleWishlistItem(item);
    setItems(getWishlistItems().map((entry) => ({ ...entry, isAvailable: true })));
    return added;
  }, [error, items, pendingGuestItems, removeItem, resolvedUserId, sessionState.isPending, source, userId]);

  const isSaved = useCallback((productId: string) => items.some((item) => (item.productId ?? item.id) === productId), [items]);
  const sessionResolved = !sessionState.isPending && resolvedUserId === userId;
  const visibleItems = sessionResolved ? items : EMPTY;
  const visibleSource = sessionResolved ? source : "loading";
  const value = useMemo(() => ({
    items: visibleItems,
    source: visibleSource,
    isLoading: isLoading || !sessionResolved,
    error: sessionResolved ? error : null,
    isSaved,
    toggleItem,
    removeItem,
    refresh,
  }), [visibleItems, visibleSource, isLoading, sessionResolved, error, isSaved, toggleItem, removeItem, refresh]);

  return <WishlistContext.Provider value={value}>{children}</WishlistContext.Provider>;
}
