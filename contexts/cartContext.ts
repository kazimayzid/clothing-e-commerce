import { createContext, useContext } from "react";
import type { CartItem } from "@/types/cart";
import type { CartAddResult } from "@/lib/cart-add-policy";
import type { CouponQuote } from "@/lib/coupon-contract";

export type CartSource = "loading" | "guest" | "database" | "blocked" | "error";

export interface CartContextValue {
  items: CartItem[];
  pendingGuestItems: CartItem[];
  source: CartSource;
  isLoading: boolean;
  error: string | null;
  couponCode: string | null;
  couponQuote: CouponQuote | null;
  couponError: string | null;
  couponLoading: boolean;
  applyCoupon: (code: string) => Promise<void>;
  removeCoupon: () => Promise<void>;
  addItem: (item: CartItem) => Promise<CartAddResult>;
  changeQuantity: (id: string, delta: number) => Promise<void>;
  removeItem: (id: string) => Promise<void>;
  removePendingGuestItem: (id: string) => void;
  clearCart: () => Promise<void>;
  refresh: () => Promise<void>;
}

export const CartContext = createContext<CartContextValue | undefined>(undefined);

export function useCart() {
  const context = useContext(CartContext);
  if (!context) throw new Error("useCart must be used inside CartProvider.");
  return context;
}
