import type { CouponQuote } from "@/lib/coupon-contract";

export function getPriceBreakdown(input: {
  itemSubtotal: number;
  configuredShippingAmount: number | null;
  quote: CouponQuote | null;
  mixedCurrencies: boolean;
}) {
  const { itemSubtotal, configuredShippingAmount, quote, mixedCurrencies } = input;
  const subtotal = mixedCurrencies ? null : quote?.summary.subtotal ?? itemSubtotal;
  const shippingAmount = mixedCurrencies
    ? null
    : quote
      ? quote.summary.shippingAmount
      : configuredShippingAmount;
  const total = mixedCurrencies
    ? null
    : quote
      ? quote.summary.total
      : shippingAmount === null
        ? null
        : itemSubtotal + shippingAmount;

  return {
    subtotal,
    couponDiscount: quote && !mixedCurrencies
      ? quote.discountType === "FREE_SHIPPING"
        ? 0
        : quote.summary.discountAmount
      : null,
    shippingDiscount: !mixedCurrencies && quote?.discountType === "FREE_SHIPPING"
      ? quote.summary.shippingDiscount
      : null,
    shippingAmount,
    total,
    currency: quote?.summary.currency,
  };
}
