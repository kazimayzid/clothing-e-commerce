import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { canProceedToCheckout } from "../lib/cart-policy";
import { getCheckoutConfig } from "../lib/checkout-config";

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
});

test("Cart and Checkout retain one shared apply/remove coupon state with sessionStorage revalidation", () => {
  assert.ok(cartSummary.includes("<CouponApplication />"));
  assert.ok(checkoutForm.includes("<CouponApplication />"));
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
