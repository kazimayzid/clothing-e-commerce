import type { CouponQuote } from "@/lib/coupon-contract";
import { getPriceBreakdown } from "@/lib/price-breakdown";

export default function PriceBreakdown({
  itemSubtotal,
  currency,
  configuredShippingAmount,
  quote,
  mixedCurrencies,
}: {
  itemSubtotal: number;
  currency: string;
  configuredShippingAmount: number | null;
  quote: CouponQuote | null;
  mixedCurrencies: boolean;
}) {
  const breakdown = getPriceBreakdown({ itemSubtotal, configuredShippingAmount, quote, mixedCurrencies });
  const displayCurrency = breakdown.currency ?? currency;
  const format = (amount: number) => new Intl.NumberFormat("en-GB", { style: "currency", currency: displayCurrency }).format(amount);
  const shippingUnavailable = !mixedCurrencies && breakdown.shippingAmount === null;

  return <div aria-label="Price breakdown" className="flex flex-col gap-3 border-t border-neutral-200 pt-5 text-sm text-neutral-700">
    <div className="flex justify-between gap-4"><span>Merchandise Subtotal</span><span className="font-medium">{breakdown.subtotal === null ? "Mixed currencies" : format(breakdown.subtotal)}</span></div>
    {breakdown.couponDiscount !== null && <div className="flex justify-between gap-4 text-emerald-800"><span>Coupon Discount{quote?.code ? ` · ${quote.code}` : ""}</span><span>−{format(breakdown.couponDiscount)}</span></div>}
    {breakdown.shippingDiscount !== null && breakdown.shippingDiscount > 0 && <div className="flex justify-between gap-4 text-emerald-800"><span>Shipping discount</span><span>−{format(breakdown.shippingDiscount)}</span></div>}
    <div className="flex justify-between gap-4"><span>Shipping</span><span>{breakdown.shippingAmount === null ? "—" : format(breakdown.shippingAmount)}</span></div>
    <div className="flex justify-between gap-4 border-t border-neutral-200 pt-4 font-bold text-neutral-900"><span>Final Total / Payable Total</span><span className="font-serif text-xl">{breakdown.total === null ? "—" : format(breakdown.total)}</span></div>
    {mixedCurrencies
      ? <p role="alert" className="text-xs leading-relaxed text-rose-700">Items use different currencies. Shipping and a combined total cannot be calculated until the cart uses one currency.</p>
      : shippingUnavailable
        ? <p role="alert" className="text-xs leading-relaxed text-amber-800">Shipping and the final total are unavailable until valid shipping settings are configured.</p>
        : null}
  </div>;
}
