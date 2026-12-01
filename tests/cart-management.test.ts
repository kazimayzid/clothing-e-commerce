import assert from "node:assert/strict";
import test from "node:test";
import { canUseRegisteredCustomerCart, resolveCartMergeDecision } from "../lib/cart-policy";
import { addCartItemSchema, guestCartMergeSchema, updateCartItemSchema } from "../lib/cart-validation";
import { getVariantCartLineId } from "../lib/product-selection";
import { getCartItems, saveCartItem, setGuestCartVariantQuantity } from "../contexts/actionStorage";
import { hashCartMergeRequest } from "../lib/cart-idempotency";
import { resolveCartAddResult } from "../lib/cart-add-policy";

test("registered carts require an active CUSTOMER-only account", () => {
  assert.equal(canUseRegisteredCustomerCart({ isActive: true, scopes: ["CUSTOMER"], customerStatus: "ACTIVE" }), true);
  assert.equal(canUseRegisteredCustomerCart({ isActive: true, scopes: ["CUSTOMER"] }), false);
  assert.equal(canUseRegisteredCustomerCart({ isActive: true, scopes: ["CUSTOMER"], customerStatus: null }), false);
  assert.equal(canUseRegisteredCustomerCart({ isActive: true, scopes: ["ADMIN"] }), false);
  assert.equal(canUseRegisteredCustomerCart({ isActive: true, scopes: ["CUSTOMER", "ADMIN"] }), false);
  assert.equal(canUseRegisteredCustomerCart({ isActive: false, scopes: ["CUSTOMER"] }), false);
  assert.equal(canUseRegisteredCustomerCart({ isActive: true, scopes: ["CUSTOMER"], customerStatus: "BLOCKED" }), false);
});

test("cart identity is variant-specific and duplicate additions target one line", () => {
  const redSmall = getVariantCartLineId("product-1", "variant-red-s");
  const blueSmall = getVariantCartLineId("product-1", "variant-blue-s");
  assert.notEqual(redSmall, blueSmall);
  assert.equal(getVariantCartLineId("product-1", "variant-red-s"), redSmall);
});

test("cart add action treats an existing variant as a duplicate but allows a different variant", () => {
  assert.equal(resolveCartAddResult(undefined, "variant-red-s"), "added");
  assert.equal(resolveCartAddResult("variant-red-s", "variant-red-s"), "already-added");
  assert.equal(resolveCartAddResult("variant-red-s", "variant-blue-s"), "added");
});

test("guest LocalStorage remains compatible and merges duplicate variant additions", () => {
  const oldStorage = globalThis.localStorage;
  const oldWindow = globalThis.window;
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  } });
  Object.defineProperty(globalThis, "window", { configurable: true, value: {
    dispatchEvent: () => true,
  } });
  try {
    values.set("store-cart-items", JSON.stringify([{
      id: "legacy-product-id", productId: "legacy-product-id", title: "Legacy product", variant: "Standard",
      quantity: 1, price: 15, imageSrc: "legacy.jpg",
    }]));
    assert.equal(getCartItems()[0]?.productId, "legacy-product-id");
    const first = {
      id: "line-a", productId: "product-a", variantId: "variant-a", title: "Product A", variant: "Red / S",
      quantity: 1, price: 20, imageSrc: "product-a.jpg",
    };
    saveCartItem(first);
    saveCartItem({ ...first, quantity: 2 });
    saveCartItem({ ...first, id: "line-b", variantId: "variant-b", variant: "Blue / S", quantity: 1 });
    const saved = getCartItems().filter((item) => item.productId === "product-a");
    assert.equal(saved.length, 2);
    assert.equal(saved.find((item) => item.variantId === "variant-a")?.quantity, 3);
    assert.equal(saved.find((item) => item.variantId === "variant-b")?.quantity, 1);
    setGuestCartVariantQuantity("variant-a", 4);
    assert.equal(getCartItems().find((item) => item.variantId === "variant-a")?.quantity, 4);
    assert.throws(() => saveCartItem({ ...first, quantity: 101 }), /integer from 1 to 100/);
  } finally {
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: oldStorage });
    Object.defineProperty(globalThis, "window", { configurable: true, value: oldWindow });
  }
});

test("cart APIs validate quantities and guest merge limits", () => {
  const operationId = "97bf7932-3220-4f78-9c2e-99bcb9d638f3";
  const variantId = "4b2c913c-42b8-4fd1-8f4e-f8592b47de2f";
  assert.equal(addCartItemSchema.safeParse({ variantId, quantity: 1 }).success, true);
  assert.equal(addCartItemSchema.safeParse({ variantId, quantity: 101 }).success, false);
  assert.equal(updateCartItemSchema.safeParse({ quantity: 0 }).success, false);
  assert.equal(guestCartMergeSchema.safeParse({ operationId, items: [{ variantId, quantity: 1, expectedQuantity: 0 }] }).success, true);
  assert.equal(guestCartMergeSchema.safeParse({ operationId, items: [{ variantId, quantity: 1, expectedQuantity: 0 }, { variantId, quantity: 1, expectedQuantity: 0 }] }).success, false);
  assert.equal(guestCartMergeSchema.safeParse({ operationId, items: [{ variantId, quantity: 100, expectedQuantity: 0 }], }).success, true);
  const withinTotal = Array.from({ length: 10 }, (_, index) => ({ variantId: `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`, quantity: 100, expectedQuantity: 0 }));
  const overTotal = [...withinTotal, { variantId: "00000000-0000-4000-8000-000000000011", quantity: 1, expectedQuantity: 0 }];
  assert.equal(guestCartMergeSchema.safeParse({ operationId, items: withinTotal }).success, true);
  assert.equal(guestCartMergeSchema.safeParse({ operationId, items: overTotal }).success, false);
});

test("durable merge request hashes are order-independent and detect changed input", () => {
  const first = [
    { variantId: "variant-b", quantity: 2, expectedQuantity: 1 },
    { variantId: "variant-a", quantity: 3, expectedQuantity: 0 },
  ];
  assert.equal(hashCartMergeRequest(first), hashCartMergeRequest([...first].reverse()));
  assert.notEqual(hashCartMergeRequest(first), hashCartMergeRequest([{ ...first[0], quantity: 1 }, first[1]]));
});

test("guest merge combines with the registered baseline and caps at stock and line quantity limits", () => {
  assert.deepEqual(resolveCartMergeDecision({ currentQuantity: 3, expectedQuantity: 3, guestQuantity: 2, stockQuantity: 10, isAvailable: true }), {
    kind: "apply", targetQuantity: 5, addedQuantity: 2, adjusted: false,
  });
  assert.deepEqual(resolveCartMergeDecision({ currentQuantity: 90, expectedQuantity: 90, guestQuantity: 20, stockQuantity: 150, isAvailable: true }), {
    kind: "apply", targetQuantity: 100, addedQuantity: 10, adjusted: true,
  });
  assert.equal(resolveCartMergeDecision({ currentQuantity: 2, expectedQuantity: 2, guestQuantity: 5, stockQuantity: 4, isAvailable: true }).kind, "apply");
});

test("repeated guest merge request is idempotent and concurrent cart changes conflict", () => {
  const request = { expectedQuantity: 4, guestQuantity: 3, stockQuantity: 20, isAvailable: true };
  const first = resolveCartMergeDecision({ ...request, currentQuantity: 4 });
  assert.equal(first.kind, "apply");
  const repeated = resolveCartMergeDecision({ ...request, currentQuantity: 7 });
  assert.deepEqual(repeated, { kind: "already-applied", targetQuantity: 7 });
  assert.equal(resolveCartMergeDecision({ ...request, currentQuantity: 8 }).kind, "conflict");
});

test("unavailable variants and account carts exceeding current stock are rejected", () => {
  assert.equal(resolveCartMergeDecision({ currentQuantity: 0, expectedQuantity: 0, guestQuantity: 1, stockQuantity: 0, isAvailable: false }).kind, "unavailable");
  assert.equal(resolveCartMergeDecision({ currentQuantity: 5, expectedQuantity: 5, guestQuantity: 1, stockQuantity: 4, isAvailable: true }).kind, "unavailable");
});
