export type CheckoutConfig = { shippingAmount: string; taxRatePercent: string };

export function getCheckoutConfig(environment: Record<string, string | undefined>): CheckoutConfig | null {
  const shippingAmount = environment.CHECKOUT_SHIPPING_AMOUNT?.trim();
  const taxRatePercent = environment.CHECKOUT_TAX_RATE_PERCENT?.trim();
  if (!shippingAmount || !taxRatePercent) return null;
  if (!/^\d{1,10}(?:\.\d{1,2})?$/.test(shippingAmount) || !/^\d{1,3}(?:\.\d{1,4})?$/.test(taxRatePercent)) return null;
  if (Number(shippingAmount) > 9_999_999_999.99 || Number(taxRatePercent) > 100) return null;
  return { shippingAmount, taxRatePercent };
}
