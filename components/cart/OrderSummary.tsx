"use client";

import Link from "next/link";
import { ArrowRight, Lock } from "lucide-react";
import type { CartItem } from "@/types/cart";
import { useCart } from "@/contexts/cartContext";

export default function OrderSummary({ items }: { items: CartItem[] }) {
  const cart = useCart();
  const currencies = [...new Set(items.map((item) => (item.currency ?? "").trim().toUpperCase()).filter(Boolean))];
  const currency = currencies[0] ?? "GBP";
  const subtotal = items.reduce((total, item) => total + item.price * item.quantity, 0);
  const subtotalLabel = currencies.length > 1 ? "Mixed currencies" : new Intl.NumberFormat("en-GB", { style: "currency", currency }).format(subtotal);
  const hasUnavailableItems = items.some((item) => !item.variantId || item.isAvailable === false);
  const canCheckout = items.length > 0 && currencies.length === 1 && !hasUnavailableItems && !cart.isLoading;

  return <section className="relative w-full lg:w-5/12 xl:w-1/3">
    <div className="sticky top-28 border border-neutral-200 bg-neutral-50/70 p-6 shadow-sm md:p-8">
      <h2 className="mb-6 font-serif text-2xl text-neutral-900">Bag Summary</h2>
      <div className="mb-6 flex flex-col gap-3 border-b border-neutral-200 pb-6 text-sm text-neutral-800">
        <div className="flex justify-between gap-4"><span className="text-neutral-500">Subtotal</span><span className="font-medium">{subtotalLabel}</span></div>
        <p className="text-xs leading-relaxed text-neutral-500">Shipping and tax are shown securely at checkout.</p>
      </div>
      <div className="mb-6 flex items-baseline justify-between gap-3">
        <span className="text-xs font-bold uppercase tracking-widest text-neutral-900">Subtotal</span>
        <span className="font-serif text-2xl font-bold text-neutral-900">{subtotalLabel}</span>
      </div>
      {currencies.length > 1 && <p role="alert" className="mb-4 text-xs leading-relaxed text-rose-700">Your bag contains more than one currency. Remove items until all products use the same currency to continue.</p>}
      {hasUnavailableItems && <p role="alert" className="mb-4 text-xs leading-relaxed text-amber-800">Review or remove unavailable items before continuing to checkout.</p>}
      <Link aria-disabled={!canCheckout} tabIndex={canCheckout ? undefined : -1} href={canCheckout ? "/checkout" : "/cart"} className={`flex w-full items-center justify-center gap-2 px-6 py-4 text-xs font-bold uppercase tracking-widest transition-colors ${canCheckout ? "bg-neutral-900 text-white hover:bg-neutral-800" : "pointer-events-none bg-neutral-300 text-neutral-500"}`}>
        Proceed to Checkout <ArrowRight className="size-4" />
      </Link>
      <div className="mt-5 flex items-center justify-center gap-1.5 text-neutral-500"><Lock className="size-3.5" /><span className="text-[10px] font-semibold uppercase tracking-wider">No payment is collected in this release</span></div>
    </div>
  </section>;
}
