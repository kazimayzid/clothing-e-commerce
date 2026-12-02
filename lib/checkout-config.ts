export type CheckoutConfig = { shippingAmount: string };

export function getCheckoutConfig(environment: Record<string, string | undefined>): CheckoutConfig | null {
  const shippingAmount = environment.CHECKOUT_SHIPPING_AMOUNT?.trim();
  if (!shippingAmount) return null;
  if (!/^\d{1,10}(?:\.\d{1,2})?$/.test(shippingAmount)) return null;
  if (Number(shippingAmount) > 9_999_999_999.99) return null;
  return { shippingAmount };
}
