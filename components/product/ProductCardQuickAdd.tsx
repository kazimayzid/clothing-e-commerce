"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { MouseEvent } from "react";
import { toast } from "sonner";
import { useCart } from "@/contexts/cartContext";
import { getVariantCartLineId } from "@/lib/product-selection";
import ProductCardNavigationFeedback from "@/components/product/ProductCardNavigationFeedback";
import { Check } from "lucide-react";

export type ProductCardVariant = {
  id: string;
  name: string;
  size: string | null;
  colorName: string | null;
  colorHex?: string | null;
  imageSrc?: string;
  primaryImageSrc?: string;
  isAvailable: boolean;
};

export default function ProductCardQuickAdd({
  product,
  selectedColorName,
  navigationPending = false,
  onProductNavigate,
  onNavigationSettled,
}: {
  product: { id: string; slug: string; title: string; price: string; currency?: string; imageSrc: string; variants: ProductCardVariant[] };
  selectedColorName?: string;
  navigationPending?: boolean;
  onProductNavigate?: (event: MouseEvent<HTMLAnchorElement>) => void;
  onNavigationSettled?: () => void;
}) {
  const purchasable = product.variants.filter((variant) => variant.isAvailable);
  const [busy, setBusy] = useState(false);
  const [alreadyAdded, setAlreadyAdded] = useState(false);
  const { addItem, source } = useCart();
  useEffect(() => {
    if (!alreadyAdded) return;
    const timer = window.setTimeout(() => setAlreadyAdded(false), 1600);
    return () => window.clearTimeout(timer);
  }, [alreadyAdded]);
  const hasColorVariants = product.variants.some((variant) => Boolean(variant.colorName?.trim()));
  const selectedColorKey = selectedColorName?.trim().toLocaleLowerCase();
  const matchingVariants = hasColorVariants
    ? selectedColorKey
      ? purchasable.filter((variant) => variant.colorName?.trim().toLocaleLowerCase() === selectedColorKey)
      : []
    : purchasable;
  const selected = matchingVariants.length === 1 ? matchingVariants[0] : undefined;

  async function addSelectedVariant() {
    if (!selected || busy) return;
    setBusy(true);
    try {
      const result = await addItem({
        id: getVariantCartLineId(product.id, selected.id),
        productId: product.id,
        variantId: selected.id,
        selectedOptions: {
          ...(selected.colorName ? { color: selected.colorName } : {}),
          ...(selected.size ? { size: selected.size } : {}),
        },
        slug: product.slug,
        title: product.title,
        variant: [selected.colorName, selected.size].filter(Boolean).join(" / ") || selected.name,
        price: Number(product.price),
        quantity: 1,
        imageSrc: product.imageSrc,
        currency: product.currency,
      });
      if (result === "already-added") setAlreadyAdded(true);
      else toast.success("Added to your bag");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not add this option to your bag.");
    } finally {
      setBusy(false);
    }
  }

  const unavailable = purchasable.length === 0 || (hasColorVariants && Boolean(selectedColorKey) && matchingVariants.length === 0);
  const needsProductOptions = !unavailable && !selected;
  const productHref = `/products/${product.slug}`;

  return (
    <div className="mt-3">
      {needsProductOptions ? <Link
        href={productHref}
        onClick={onProductNavigate}
        aria-busy={navigationPending || undefined}
        className="flex h-9 w-full items-center justify-center rounded border border-neutral-300 px-3 text-xs font-semibold text-neutral-800 transition hover:border-neutral-500 focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        {hasColorVariants && !selectedColorKey ? "Choose a color" : "Choose options"}
        <ProductCardNavigationFeedback
          active={navigationPending}
          onSettled={onNavigationSettled ?? (() => undefined)}
          showOverlay={false}
        />
      </Link> : <button
        type="button"
        onClick={() => void addSelectedVariant()}
        disabled={unavailable || !selected || busy || source === "loading"}
        className="h-9 w-full rounded bg-neutral-900 px-3 text-xs font-semibold text-white transition hover:bg-neutral-700 disabled:cursor-not-allowed disabled:opacity-45"
      >
        {busy || source === "loading" ? "Checking stock…" : unavailable ? "Currently unavailable" : alreadyAdded ? <><Check className="mr-1 inline size-3.5" />Already added</> : "Add to bag"}
      </button>}
    </div>
  );
}
