"use client";

import { useState } from "react";
import { Check, LoaderCircle, Tag, X } from "lucide-react";
import { toast } from "sonner";
import { useCart } from "@/contexts/cartContext";

export default function CouponApplication() {
  const { couponCode, couponQuote, couponError, couponLoading, applyCoupon, removeCoupon } = useCart();
  const [code, setCode] = useState("");
  const applied = couponCode && couponQuote?.valid ? couponQuote : null;

  async function apply(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      await applyCoupon(code);
      setCode("");
      toast.success("Coupon applied");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not apply this coupon.");
    }
  }

  async function remove() {
    try {
      await removeCoupon();
      setCode("");
      toast.success("Coupon removed");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not remove this coupon.");
    }
  }

  return <section className="border-y border-neutral-200 py-5" aria-label="Coupon code">
    <div className="mb-3 flex items-center gap-2 text-xs font-semibold text-neutral-800"><Tag className="size-4 text-neutral-500" />Coupon code</div>
    {applied ? <div className="flex items-start justify-between gap-3 rounded border border-emerald-200 bg-emerald-50/70 p-3">
      <div className="min-w-0"><p className="flex items-center gap-1.5 text-xs font-semibold text-emerald-900"><Check className="size-3.5" />{applied.code} applied</p><p className="mt-1 text-[11px] leading-relaxed text-emerald-800">{applied.discountType === "FREE_SHIPPING" ? "Free shipping" : `You save ${new Intl.NumberFormat("en-GB", { style: "currency", currency: applied.summary.currency }).format(applied.summary.discountAmount)}`}</p></div>
      <button type="button" disabled={couponLoading} onClick={() => void remove()} className="inline-flex shrink-0 items-center gap-1 text-[10px] font-medium text-neutral-600 underline underline-offset-2 disabled:opacity-50"><X className="size-3" />Remove</button>
    </div> : <form onSubmit={(event) => void apply(event)} className="flex gap-2">
      <label className="sr-only" htmlFor="coupon-code-input">Coupon code</label>
      <input id="coupon-code-input" value={code} onChange={(event) => setCode(event.target.value)} maxLength={32} autoCapitalize="characters" placeholder="Enter code" className="min-w-0 flex-1 border border-neutral-300 bg-white px-3 py-2.5 text-xs uppercase outline-none focus:border-neutral-700" />
      <button type="submit" disabled={!code.trim() || couponLoading} className="inline-flex min-w-20 items-center justify-center gap-1.5 border border-neutral-900 px-3 text-[10px] font-semibold uppercase tracking-wide text-neutral-900 transition-colors hover:bg-neutral-900 hover:text-white disabled:cursor-not-allowed disabled:border-neutral-300 disabled:text-neutral-400">
        {couponLoading ? <LoaderCircle className="size-3.5 animate-spin" /> : "Apply"}
      </button>
    </form>}
    {couponCode && !applied && <button type="button" disabled={couponLoading} onClick={() => void remove()} className="mt-2 text-[10px] font-medium text-neutral-500 underline underline-offset-2 disabled:opacity-50">Remove saved coupon</button>}
    {couponError && <p role="alert" className="mt-2 text-[11px] leading-relaxed text-rose-700">{couponError}</p>}
    {couponCode && !couponQuote && !couponError && <p className="mt-2 text-[11px] text-neutral-500">Rechecking coupon eligibility…</p>}
  </section>;
}
