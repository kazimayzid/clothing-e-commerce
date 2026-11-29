"use client";

import { Heart } from "lucide-react";
import { toast } from "sonner";
import { publishWishlistFeedback, type StoredWishlistEntry } from "@/contexts/actionStorage";
import { useWishlist } from "@/contexts/wishlistContext";

export default function ProductCardWishlistButton({ item }: { item: StoredWishlistEntry }) {
  const wishlist = useWishlist();
  const isSaved = wishlist.isSaved(item.id);

  return (
    <button
      type="button"
      aria-label={isSaved ? `Remove ${item.title} from wishlist` : `Add ${item.title} to wishlist`}
      aria-pressed={isSaved}
      disabled={wishlist.isLoading}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        void wishlist.toggleItem(item).then(publishWishlistFeedback).catch((error: unknown) => {
          toast.error(error instanceof Error ? error.message : "Could not update your wishlist.");
        });
      }}
      onPointerDown={(event) => event.stopPropagation()}
      className={`absolute right-3 top-3 z-10 flex size-9 items-center justify-center rounded-full bg-white/90 shadow-sm backdrop-blur-sm transition-all duration-200 hover:scale-105 active:scale-90 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60 ${isSaved ? "text-rose-600" : "text-neutral-600 hover:text-neutral-900"}`}
    >
      <Heart className={`size-[18px] transition-all duration-200 ${isSaved ? "fill-rose-600 stroke-rose-600" : "fill-transparent"}`} aria-hidden="true" />
    </button>
  );
}
