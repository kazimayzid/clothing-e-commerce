"use client";

import Image from "next/image";
import Link from "next/link";
import { Trash2, Plus, Minus } from "lucide-react";
import { useState } from "react";
import { CartItem } from "@/types/cart";

interface CartItemRowProps {
  item: CartItem;
  onUpdateQuantity: (id: string, delta: number) => void | Promise<void>;
  onRemove: (id: string) => void | Promise<void>;
  pendingGuestItem?: boolean;
}

export default function CartItemRow({
  item,
  onUpdateQuantity,
  onRemove,
  pendingGuestItem = false,
}: CartItemRowProps) {
  const [busy, setBusy] = useState(false);
  async function run(action: () => void | Promise<void>) {
    if (busy) return;
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex gap-4 md:gap-6 items-start pt-6 first:pt-0 border-t first:border-t-0 border-neutral-200">
      {/* Thumbnail */}
      <Link
        href={item.slug ? `/products/${item.slug}` : "#"}
        className="relative w-24 md:w-32 aspect-[3/4] bg-neutral-100 overflow-hidden rounded flex-shrink-0"
      >
        <Image
          src={item.imageSrc}
          alt={item.title}
          fill
          sizes="(max-width: 768px) 96px, 128px"
          className="object-cover"
        />
      </Link>

      {/* Item Details */}
      <div className="flex-grow flex flex-col justify-between h-full py-1">
        <div className="flex justify-between items-start gap-2">
          <div>
            <h3 className="font-serif text-lg md:text-xl text-neutral-900 font-medium leading-snug">
              <Link href={item.slug ? `/products/${item.slug}` : "#"}>
                {item.title}
              </Link>
            </h3>
            <p className="text-xs md:text-sm text-neutral-500 mt-0.5">
              {item.variant}
            </p>
            {item.sku && <p className="mt-1 font-mono text-[10px] text-neutral-400">SKU {item.sku}</p>}
            {item.availabilityMessage && <p className="mt-2 max-w-md text-xs leading-relaxed text-amber-800">{item.availabilityMessage}</p>}
          </div>
          <span className="text-sm md:text-base font-semibold text-neutral-900">
            {new Intl.NumberFormat("en-GB", { style: "currency", currency: item.currency ?? "GBP" }).format(item.price * item.quantity)}
          </span>
        </div>

        {/* Quantity Controls & Remove Action */}
        {!pendingGuestItem && <div className="flex justify-between items-center mt-6">
          <div className="flex items-center border border-neutral-300 rounded overflow-hidden">
            <button
              type="button"
              onClick={() => void run(() => onUpdateQuantity(item.id, -1))}
              disabled={busy}
              aria-label="Decrease quantity"
              className="w-8 h-8 flex items-center justify-center text-neutral-600 hover:text-black hover:bg-neutral-100 transition-colors"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <span className="w-8 text-center text-xs font-semibold text-neutral-900 select-none">
              {item.quantity}
            </span>
            <button
              type="button"
              onClick={() => void run(() => onUpdateQuantity(item.id, 1))}
              disabled={busy || item.isAvailable === false || (item.stockQuantity !== undefined && item.quantity >= item.stockQuantity)}
              aria-label="Increase quantity"
              className="w-8 h-8 flex items-center justify-center text-neutral-600 hover:text-black hover:bg-neutral-100 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => void run(() => onRemove(item.id))}
            disabled={busy}
            className="text-[11px] font-semibold tracking-wider uppercase text-neutral-500 hover:text-red-600 transition-colors flex items-center gap-1 cursor-pointer disabled:opacity-50"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Remove</span>
          </button>
        </div>}
        {pendingGuestItem && <button
          type="button"
          onClick={() => void run(() => onRemove(item.id))}
          disabled={busy}
          className="mt-5 flex w-fit items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-neutral-500 transition-colors hover:text-red-600 disabled:opacity-50"
        ><Trash2 className="h-3.5 w-3.5" />Remove guest item</button>}
      </div>
    </div>
  );
}
