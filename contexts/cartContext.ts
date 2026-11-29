import { createContext, useContext } from "react";
import type { CartItem } from "@/types/cart";

export type CartSource = "loading" | "guest" | "database" | "blocked" | "error";

export interface CartContextValue {
  items: CartItem[];
  pendingGuestItems: CartItem[];
  source: CartSource;
  isLoading: boolean;
  error: string | null;
  addItem: (item: CartItem) => Promise<void>;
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
