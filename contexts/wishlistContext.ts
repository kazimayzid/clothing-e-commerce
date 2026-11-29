"use client";

import { createContext, useContext } from "react";
import type { StoredWishlistEntry } from "@/contexts/actionStorage";

export type WishlistEntry = StoredWishlistEntry & {
  productId?: string;
  currency?: string;
  isAvailable?: boolean;
};

export type WishlistSource = "loading" | "guest" | "database" | "error";

export interface WishlistContextValue {
  items: WishlistEntry[];
  source: WishlistSource;
  isLoading: boolean;
  error: string | null;
  isSaved: (productId: string) => boolean;
  toggleItem: (item: StoredWishlistEntry) => Promise<boolean>;
  removeItem: (productId: string) => Promise<void>;
  refresh: () => Promise<void>;
}

export const WishlistContext = createContext<WishlistContextValue | undefined>(undefined);

export function useWishlist() {
  const context = useContext(WishlistContext);
  if (!context) throw new Error("useWishlist must be used inside WishlistProvider.");
  return context;
}
