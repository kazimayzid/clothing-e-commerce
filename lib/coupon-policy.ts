export type CouponDiscountKind = "PERCENTAGE" | "FIXED_AMOUNT" | "FREE_SHIPPING";

export type CouponDiscountInput = {
  type: CouponDiscountKind;
  value: number;
  eligibleSubtotal: number;
  maximumDiscountAmount?: number | null;
  shippingAmount: number;
};

const cents = (value: number) => Math.max(0, Math.round((value + Number.EPSILON) * 100));
const dollars = (value: number) => value / 100;

export function normalizeCouponCode(value: string) {
  return value.trim().toUpperCase();
}

export function requiresConfiguredShipping(type: CouponDiscountKind) {
  return type === "FREE_SHIPPING";
}

export function calculateCouponOrderTotal(input: { subtotal: number; productDiscountAmount: number; shippingAmount: number | null }) {
  if (input.shippingAmount === null) return null;
  return dollars(Math.max(0, cents(input.subtotal) - cents(input.productDiscountAmount) + cents(input.shippingAmount)));
}

export function calculateCouponDiscount(input: CouponDiscountInput) {
  const eligibleCents = cents(input.eligibleSubtotal);
  const shippingCents = cents(input.shippingAmount);
  if (input.type === "FREE_SHIPPING") {
    return { discountAmount: dollars(shippingCents), shippingAmount: 0, productDiscountAmount: 0 };
  }
  let discountCents = input.type === "PERCENTAGE"
    ? Math.round(eligibleCents * input.value / 100)
    : cents(input.value);
  if (input.maximumDiscountAmount != null) discountCents = Math.min(discountCents, cents(input.maximumDiscountAmount));
  discountCents = Math.min(Math.max(0, discountCents), eligibleCents);
  return { discountAmount: dollars(discountCents), shippingAmount: dollars(shippingCents), productDiscountAmount: dollars(discountCents) };
}

export function couponProductEligibility(input: {
  productId: string;
  categoryId: string;
  includedProductIds: ReadonlySet<string>;
  includedCategoryIds: ReadonlySet<string>;
  excludedProductIds: ReadonlySet<string>;
  excludedCategoryIds: ReadonlySet<string>;
}) {
  if (input.excludedProductIds.has(input.productId) || input.excludedCategoryIds.has(input.categoryId)) return false;
  const hasInclusions = input.includedProductIds.size > 0 || input.includedCategoryIds.size > 0;
  return !hasInclusions || input.includedProductIds.has(input.productId) || input.includedCategoryIds.has(input.categoryId);
}

export function couponValidityError(input: {
  exists: boolean;
  active: boolean;
  archived: boolean;
  startsAt: Date;
  expiresAt: Date;
  now: Date;
  eligibleSubtotal: number;
  minimumSubtotal: number;
  usageCount: number;
  usageLimit: number | null;
  customerUsageCount: number;
  perCustomerUsageLimit: number | null;
  firstOrderOnly: boolean;
  hasPreviousOrder: boolean;
  allowGuestCustomers: boolean;
  isGuest: boolean;
  couponCurrency: string | null;
  orderCurrency: string;
}) {
  if (!input.exists) return "COUPON_NOT_FOUND";
  if (!input.active || input.archived) return "COUPON_INACTIVE";
  if (input.now < input.startsAt) return "COUPON_NOT_STARTED";
  if (input.now >= input.expiresAt) return "COUPON_EXPIRED";
  if (input.usageLimit !== null && input.usageCount >= input.usageLimit) return "COUPON_EXHAUSTED";
  if (input.perCustomerUsageLimit !== null && input.customerUsageCount >= input.perCustomerUsageLimit) return "COUPON_CUSTOMER_LIMIT";
  if (input.firstOrderOnly && input.hasPreviousOrder) return "COUPON_FIRST_ORDER_ONLY";
  if (input.isGuest && !input.allowGuestCustomers) return "COUPON_GUEST_NOT_ALLOWED";
  if (input.couponCurrency && input.couponCurrency.trim().toUpperCase() !== input.orderCurrency.trim().toUpperCase()) return "COUPON_CURRENCY_MISMATCH";
  if (input.eligibleSubtotal < input.minimumSubtotal) return "COUPON_MINIMUM_NOT_MET";
  return null;
}
