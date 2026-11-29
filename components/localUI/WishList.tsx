"use client";

import Button from "../shared/Button";
import { publishWishlistFeedback, type StoredWishlistEntry } from "@/contexts/actionStorage";
import { useWishlist } from "@/contexts/wishlistContext";
import { toast } from "sonner";

export default function Wishlist({ item }: { item: StoredWishlistEntry }) {
  const wishlist = useWishlist();
  const saved = wishlist.isSaved(item.id);
  return (
    <Button
      type="button"
      disabled={wishlist.isLoading}
      onClick={() => void wishlist.toggleItem(item).then(publishWishlistFeedback).catch((error: unknown) => toast.error(error instanceof Error ? error.message : "Could not update your wishlist."))}
      className="bg-transparent border cursor-pointer border-neutral-300 hover:border-black text-neutral-700"
    >
      {saved ? "Saved to Wishlist" : "Save to Wishlist"}
    </Button>
  );
}
