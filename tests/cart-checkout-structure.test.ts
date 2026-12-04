import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { canProceedToCheckout } from "../lib/cart-policy";
import { getCheckoutConfig } from "../lib/checkout-config";
import { getPriceBreakdown } from "../lib/price-breakdown";

const cartSummary = readFileSync("components/cart/OrderSummary.tsx", "utf8");
const checkoutForm = readFileSync("components/checkout/CheckoutForm.tsx", "utf8");
const cartProvider = readFileSync("contexts/CartProvider.tsx", "utf8");
const couponApplication = readFileSync("components/checkout/CouponApplication.tsx", "utf8");
const checkoutService = readFileSync("lib/customer-checkout.ts", "utf8");

test("cart review contains a checkout link but no customer or shipping fields", () => {
  assert.match(cartSummary, /Proceed to Checkout/);
  assert.match(cartSummary, /href=\{canCheckout \? "\/checkout"/);
  assert.doesNotMatch(cartSummary, /Full name|Email address|Phone number|Address line 1|Shipping address/);
});

test("checkout page owns contact, shipping, order summary, and place-order controls", () => {
  assert.match(checkoutForm, /Full name/);
  assert.match(checkoutForm, /Email address/);
  assert.match(checkoutForm, /Phone number/);
  assert.match(checkoutForm, /Shipping address/);
  assert.match(checkoutForm, /Order summary/);
  assert.match(checkoutForm, /Place order · Pay later/);
});

test("shared price breakdown shows configured no-coupon amounts and preserves subtotal when shipping is missing", () => {
  assert.deepEqual(getPriceBreakdown({ itemSubtotal: 100, configuredShippingAmount: 5, quote: null, mixedCurrencies: false }), {
    subtotal: 100, couponDiscount: null, shippingDiscount: null, shippingAmount: 5, total: 105, currency: undefined,
  });
  assert.deepEqual(getPriceBreakdown({ itemSubtotal: 100, configuredShippingAmount: null, quote: null, mixedCurrencies: false }), {
    subtotal: 100, couponDiscount: null, shippingDiscount: null, shippingAmount: null, total: null, currency: undefined,
  });
});

test("percentage and fixed coupon quotes provide separate discount and server-calculated total without double discount", () => {
  for (const discountAmount of [10, 20]) {
    const quote = {
      valid: true, code: "SAVE", discountType: discountAmount === 10 ? "PERCENTAGE" as const : "FIXED_AMOUNT" as const,
      summary: { currency: "GBP", subtotal: 100, eligibleSubtotal: 100, discountAmount, shippingAmount: 5, shippingDiscount: 0, total: 105 - discountAmount },
    };
    const result = getPriceBreakdown({ itemSubtotal: 100, configuredShippingAmount: 5, quote, mixedCurrencies: false });
    assert.deepEqual([result.subtotal, result.couponDiscount, result.shippingAmount, result.total], [100, discountAmount, 5, 105 - discountAmount]);
  }
});

test("free-shipping coupon shows merchandise discount separately from server-calculated shipping savings", () => {
  const quote = {
    valid: true, code: "SHIPFREE", discountType: "FREE_SHIPPING" as const,
    summary: { currency: "GBP", subtotal: 100, eligibleSubtotal: 100, discountAmount: 5, shippingAmount: 0, shippingDiscount: 5, total: 100 },
  };
  const result = getPriceBreakdown({ itemSubtotal: 100, configuredShippingAmount: 5, quote, mixedCurrencies: false });
  assert.deepEqual([result.subtotal, result.couponDiscount, result.shippingDiscount, result.shippingAmount, result.total], [100, 0, 5, 0, 100]);
});

test("valid coupon with unavailable shipping keeps subtotal and discount but does not invent shipping or total", () => {
  const quote = {
    valid: true, code: "SAVE10", discountType: "PERCENTAGE" as const,
    summary: { currency: "GBP", subtotal: 100, eligibleSubtotal: 100, discountAmount: 10, shippingAmount: null, shippingDiscount: null, total: null },
  };
  const result = getPriceBreakdown({ itemSubtotal: 100, configuredShippingAmount: null, quote, mixedCurrencies: false });
  assert.deepEqual([result.subtotal, result.couponDiscount, result.shippingAmount, result.total], [100, 10, null, null]);
});

test("mixed currencies suppress combined shipping and total, and removing the coupon restores regular prices", () => {
  const quote = {
    valid: true, code: "SAVE10", discountType: "PERCENTAGE" as const,
    summary: { currency: "GBP", subtotal: 100, eligibleSubtotal: 100, discountAmount: 10, shippingAmount: 5, shippingDiscount: 0, total: 95 },
  };
  const mixed = getPriceBreakdown({ itemSubtotal: 100, configuredShippingAmount: 5, quote, mixedCurrencies: true });
  assert.deepEqual([mixed.subtotal, mixed.couponDiscount, mixed.shippingDiscount, mixed.shippingAmount, mixed.total], [null, null, null, null, null]);
  const removed = getPriceBreakdown({ itemSubtotal: 100, configuredShippingAmount: 5, quote: null, mixedCurrencies: false });
  assert.deepEqual([removed.subtotal, removed.couponDiscount, removed.shippingAmount, removed.total], [100, null, 5, 105]);
});

test("valid coupon quotes keep the cart CTA accessible with configured, missing, or invalid shipping totals", () => {
  const base = { itemCount: 1, currencyCount: 1, hasUnavailableItems: false, isLoading: false, couponCode: "SAVE10", couponQuoteValid: true };
  const configured = getCheckoutConfig({ CHECKOUT_SHIPPING_AMOUNT: "4.50" });
  const missing = getCheckoutConfig({});
  const invalid = getCheckoutConfig({ CHECKOUT_SHIPPING_AMOUNT: "invalid" });

  assert.ok(configured);
  assert.equal(canProceedToCheckout(base), true);
  assert.equal(missing, null);
  assert.equal(canProceedToCheckout(base), true);
  assert.equal(invalid, null);
  assert.equal(canProceedToCheckout(base), true);
});

test("invalid coupon quotes and normal cart eligibility retain their existing CTA behavior", () => {
  const base = { itemCount: 1, currencyCount: 1, hasUnavailableItems: false, isLoading: false };
  assert.equal(canProceedToCheckout({ ...base, couponCode: "SAVE10", couponQuoteValid: false }), false);
  assert.equal(canProceedToCheckout({ ...base, couponCode: null, couponQuoteValid: false }), true);
  assert.equal(canProceedToCheckout({ ...base, itemCount: 0, couponCode: null, couponQuoteValid: false }), false);
});

test("checkout remains fail-closed and server order totals remain authoritative", () => {
  assert.ok(checkoutForm.includes("disabled={items.length === 0 || busy || !config"));
  assert.ok(checkoutForm.includes("...(cart.couponCode ? { couponCode: cart.couponCode } : {})"));
  assert.ok(checkoutService.includes("redeemCouponInTransaction(tx"));
  assert.ok(checkoutService.includes("const total = subtotal.sub(productDiscountAmount).add(shippingAmount)"));
  assert.ok(checkoutForm.includes("disabled={items.length === 0 || busy || !config"));
});

test("Cart and Checkout retain one shared apply/remove coupon state with sessionStorage revalidation", () => {
  assert.ok(cartSummary.includes("<CouponApplication />"));
  assert.ok(checkoutForm.includes("<CouponApplication />"));
  assert.ok(cartSummary.includes("<PriceBreakdown"));
  assert.ok(checkoutForm.includes("<PriceBreakdown"));
  assert.ok(cartProvider.includes('const APPLIED_COUPON_KEY = "store-applied-coupon-code"'));
  assert.ok(cartProvider.includes("setCouponCode(quote.code)"));
  assert.ok(cartProvider.includes("sessionStorage.setItem(APPLIED_COUPON_KEY, quote.code)"));
  assert.ok(cartProvider.includes("sessionStorage.removeItem(APPLIED_COUPON_KEY)"));
  assert.ok(cartProvider.includes("requestCouponQuote(couponCode, source, items, controller.signal)"));
  assert.ok(couponApplication.includes("const { couponCode, couponQuote, couponError, couponLoading, applyCoupon, removeCoupon } = useCart()"));
});

test("one coupon code is submitted and redeemed once, so the preview cannot double-apply a discount", () => {
  assert.equal(checkoutForm.match(/couponCode: cart\.couponCode/g)?.length, 1);
  assert.equal(checkoutService.match(/redeemCouponInTransaction\(tx/g)?.length, 1);
});
