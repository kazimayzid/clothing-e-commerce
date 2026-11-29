"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { ArrowRight, Heart, ShoppingBag, Trash2 } from "lucide-react";
import { toast } from "sonner";
import AccountEmptyState from "@/components/account/AccountEmptyState";
import AccountPageHeader from "@/components/account/AccountPageHeader";
import { formatCustomerPrice } from "@/lib/customer-format";
import { useWishlist } from "@/contexts/wishlistContext";

export default function WishlistClient() {
  const wishlist = useWishlist();
  const [busyId, setBusyId] = useState<string | null>(null);

  async function removeItem(productId: string) {
    setBusyId(productId);
    try { await wishlist.removeItem(productId); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Could not remove this item."); }
    finally { setBusyId(null); }
  }

  if (wishlist.isLoading) return <section aria-busy="true" className="min-h-64 animate-pulse border border-stone-200 bg-white" />;
  const items = wishlist.items;

  return (
    <>
      <AccountPageHeader title="My Wishlist" description="A considered edit of the pieces you’ve saved for later." aside={<span className="inline-flex items-center gap-2 text-xs text-stone-500"><Heart className="size-4 text-[#a88238]" />{items.length} {items.length === 1 ? "saved piece" : "saved pieces"}</span>} />
      {wishlist.error && <p role="alert" className="mb-4 border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">{wishlist.error}</p>}
      {items.length === 0 ? <AccountEmptyState kind="wishlist" title="Your wishlist is waiting for something special." description="Save the pieces you love and they’ll be gathered here for you." actionLabel="Continue shopping" actionHref="/shop" /> : (
        <div className="grid grid-cols-1 gap-x-4 gap-y-7 sm:grid-cols-2 xl:grid-cols-3">
          {items.map((item) => (
            <article key={item.id} className="group min-w-0">
              <div className="relative aspect-[4/5] overflow-hidden bg-[#f1efeb]">
                <Link href={item.slug ? `/products/${item.slug}` : "/shop"} aria-label={`View ${item.title}`} className="absolute inset-0">
                  <Image src={item.imageSrc || "/images/product-placeholder.svg"} alt={item.title} fill sizes="(max-width: 640px) 100vw, (max-width: 1280px) 50vw, 30vw" className="object-cover object-top transition-transform duration-500 group-hover:scale-[1.025]" />
                </Link>
                <span className={`absolute left-3 top-3 border px-2.5 py-1 text-[9px] font-medium ${item.isAvailable === false ? "border-stone-300 bg-white/90 text-stone-500" : "border-white/70 bg-white/90 text-stone-600"}`}>{item.isAvailable === false ? "Unavailable" : "Saved"}</span>
                <button type="button" disabled={busyId === item.id} onClick={() => void removeItem(item.productId ?? item.id)} aria-label={`Remove ${item.title} from wishlist`} className="absolute right-3 top-3 flex size-9 items-center justify-center rounded-full bg-white/95 text-stone-600 transition hover:bg-white hover:text-rose-700 disabled:opacity-50 focus-visible:outline-2"><Trash2 className="size-4" /></button>
              </div>
              <div className="pt-3">
                <Link href={item.slug ? `/products/${item.slug}` : "/shop"} className="text-sm font-medium text-stone-900 hover:underline">{item.title}</Link>
                <div className="mt-2 flex items-center gap-2 text-xs"><span className="font-medium text-stone-900">{formatCustomerPrice(item.price ?? 0, item.currency ?? "GBP")}</span></div>
                <Link href={item.slug ? `/products/${item.slug}` : "/shop"} className="mt-4 inline-flex min-h-10 w-full items-center justify-center gap-2 border border-stone-900 px-3 text-[10px] font-medium text-stone-900 transition hover:bg-stone-900 hover:text-white"><ShoppingBag className="size-3.5" />Choose options to add to bag</Link>
              </div>
            </article>
          ))}
        </div>
      )}
      <div className="mt-8 flex items-center gap-2 text-[10px] text-stone-400"><ArrowRight className="size-3" />Wishlist changes sync with your account.</div>
    </>
  );
}
