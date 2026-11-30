import assert from "node:assert/strict";
import test from "node:test";
import { clampLowerPriceHandle, clampUpperPriceHandle, normalizePriceRangeSelection } from "@/lib/price-range";

test("dual price range handles remain ordered and inside the available bounds", () => {
  assert.equal(clampLowerPriceHandle(80, 60, 10, 100), 60);
  assert.equal(clampLowerPriceHandle(-5, 60, 10, 100), 10);
  assert.equal(clampUpperPriceHandle(40, 60, 10, 100), 60);
  assert.equal(clampUpperPriceHandle(200, 60, 10, 100), 100);
  assert.deepEqual(normalizePriceRangeSelection(5, 130, 10, 100), { minimum: 10, maximum: 100 });
});
