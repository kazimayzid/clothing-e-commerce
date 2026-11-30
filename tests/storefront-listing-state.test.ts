import assert from "node:assert/strict";
import test from "node:test";
import { parseStorefrontListingState } from "@/lib/storefront-listing-state";

test("storefront listing state parses repeated filters and keeps URL-compatible values", () => {
  const state = parseStorefrontListingState({
    query: "  linen shirt  ",
    color: ["Blue", "Green", "Blue"],
    size: ["M", "L"],
    gender: "women",
    sort: "price_asc",
    page: "4",
    minPrice: "25.00",
    maxPrice: "100",
    inStock: "1",
    newArrivals: "1",
    category: "women/dresses",
  });

  assert.deepEqual(state, {
    query: "linen shirt",
    page: 4,
    sort: "price_asc",
    gender: "WOMEN",
    currency: undefined,
    colors: ["Blue", "Green"],
    sizes: ["M", "L"],
    minPrice: "25.00",
    maxPrice: "100",
    inStock: true,
    newArrivals: true,
    category: "women/dresses",
  });
});

test("storefront listing state safely ignores unsupported and invalid parameters", () => {
  const state = parseStorefrontListingState({
    q: "x".repeat(150),
    gender: "OTHER",
    sort: "random",
    page: "-9",
    color: ["", "x".repeat(90)],
    minPrice: "200",
    maxPrice: "100",
    inStock: "true",
  });

  assert.deepEqual(state, {
    query: "x".repeat(100),
    page: 1,
    sort: "newest",
    gender: undefined,
    currency: undefined,
    colors: [],
    sizes: [],
    minPrice: undefined,
    maxPrice: undefined,
    inStock: false,
    newArrivals: false,
    category: undefined,
  });
});
