import assert from "node:assert/strict";
import test from "node:test";
import {
  getProductCardColors,
  getVisibleProductCardColors,
  needsLightSwatchOutline,
  PRODUCT_CARD_SWATCH_DOT_INSET,
  PRODUCT_CARD_SWATCH_GEOMETRY,
  resolveProductCardColorImage,
} from "../lib/product-card-colors";
import { shouldStartProductCardNavigation, type ProductCardLinkIntent } from "../lib/product-card-navigation";

test("product card colors group variants by color and prefer a primary image", () => {
  const colors = getProductCardColors([
    { colorName: "Brown", colorHex: "#6A3E24", imageSrc: "/brown-first.jpg" },
    { colorName: "brown", primaryImageSrc: "/brown-primary.jpg" },
    { colorName: "Blue", colorHex: "#123ABC", imageSrc: "/blue.jpg", primaryImageSrc: "/blue.jpg" },
  ]);

  assert.equal(colors.length, 2);
  assert.equal(colors[0].name, "Brown");
  assert.equal(colors[0].primaryImageSrc, "/brown-primary.jpg");
  assert.equal(colors[1].imageSrc, "/blue.jpg");
});

test("color image fallback uses common imagery and never borrows another color's image", () => {
  const [brown, blue] = getProductCardColors([
    { colorName: "Brown", imageSrc: "/brown.jpg", primaryImageSrc: "/brown.jpg" },
    { colorName: "Blue" },
  ]);

  assert.equal(resolveProductCardColorImage(blue, "/common.jpg", "/brown.jpg", "Brown"), "/common.jpg");
  assert.equal(resolveProductCardColorImage(blue, undefined, "/brown.jpg", "Brown"), undefined);
  assert.equal(resolveProductCardColorImage(brown, undefined, "/brown.jpg", "Brown"), "/brown.jpg");
});

test("product cards expose at most five color swatches with a remaining count", () => {
  const colors = getProductCardColors(Array.from({ length: 10 }, (_, index) => ({
    colorName: `Color ${index + 1}`,
    colorHex: "#123456",
  })));
  const one = getVisibleProductCardColors(colors.slice(0, 1));
  const three = getVisibleProductCardColors(colors.slice(0, 3));
  const five = getVisibleProductCardColors(colors.slice(0, 5));
  const ten = getVisibleProductCardColors(colors);

  assert.deepEqual([one.visible.length, one.remaining], [1, 0]);
  assert.deepEqual([three.visible.length, three.remaining], [3, 0]);
  assert.deepEqual([five.visible.length, five.remaining], [5, 0]);
  assert.deepEqual([ten.visible.length, ten.remaining], [5, 5]);
  assert.equal(getProductCardColors([{ colorName: null }]).length, 0);
});

test("only pale swatch colors receive a distinguishing outline", () => {
  assert.equal(needsLightSwatchOutline("#FFFFFF", "White"), true);
  assert.equal(needsLightSwatchOutline("#FFFFF0", "Ivory"), true);
  assert.equal(needsLightSwatchOutline("#171717", "Black"), false);
  assert.equal(needsLightSwatchOutline(undefined, "Cream"), true);
});

test("selected swatch ring geometry stays inside the button with an exact 2px gap", () => {
  assert.deepEqual(PRODUCT_CARD_SWATCH_GEOMETRY, { button: 22, dot: 14, gap: 2, ring: 2 });
  assert.equal(PRODUCT_CARD_SWATCH_DOT_INSET - PRODUCT_CARD_SWATCH_GEOMETRY.ring, 2);
  assert.equal(PRODUCT_CARD_SWATCH_DOT_INSET + PRODUCT_CARD_SWATCH_GEOMETRY.dot, 18);
  assert.equal(PRODUCT_CARD_SWATCH_GEOMETRY.button - PRODUCT_CARD_SWATCH_GEOMETRY.ring, 20);
});

test("product card navigation feedback preserves modified/new-tab clicks and ignores the current route", () => {
  const ordinaryClick: ProductCardLinkIntent = {
    defaultPrevented: false,
    button: 0,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
  };
  assert.equal(shouldStartProductCardNavigation(ordinaryClick, "/categories/shirts", "/products/shirt"), true);
  assert.equal(shouldStartProductCardNavigation({ ...ordinaryClick, ctrlKey: true }, "/", "/products/shirt"), false);
  assert.equal(shouldStartProductCardNavigation({ ...ordinaryClick, metaKey: true }, "/", "/products/shirt"), false);
  assert.equal(shouldStartProductCardNavigation({ ...ordinaryClick, button: 1 }, "/", "/products/shirt"), false);
  assert.equal(shouldStartProductCardNavigation({ ...ordinaryClick, defaultPrevented: true }, "/", "/products/shirt"), false);
  assert.equal(shouldStartProductCardNavigation(ordinaryClick, "/products/shirt", "/products/shirt"), false);
});
