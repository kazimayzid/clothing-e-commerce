import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const cartSummary = readFileSync("components/cart/OrderSummary.tsx", "utf8");
const checkoutForm = readFileSync("components/checkout/CheckoutForm.tsx", "utf8");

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
