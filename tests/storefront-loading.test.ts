import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const storeLayout = readFileSync("app/(store)/layout.tsx", "utf8");
const globalLoading = readFileSync("app/loading.tsx", "utf8");
const storeLoading = readFileSync("app/(store)/loading.tsx", "utf8");
const nav = readFileSync("components/ui/Menu.tsx", "utf8");
const mobileNav = readFileSync("components/localUI/MobileMenu.tsx", "utf8");
const transitionBoundary = readFileSync("components/layout/NavigationLoadingBoundary.tsx", "utf8");
const productCard = readFileSync("components/product/ProductCard.tsx", "utf8");

test("major store listing, cart, and checkout segments have route-specific loading skeletons", () => {
  assert.equal(existsSync("app/(store)/shop/loading.tsx"), true);
  assert.equal(existsSync("app/(store)/categories/[...slugs]/loading.tsx"), true);
  assert.equal(existsSync("app/(store)/cart/loading.tsx"), true);
  assert.equal(existsSync("app/(store)/checkout/loading.tsx"), true);
  assert.equal(existsSync("app/(store)/products/[slug]/loading.tsx"), true);
});

test("account retains its shared loading boundary and uses detail skeletons for key subsections", () => {
  assert.equal(existsSync("app/(account)/loading.tsx"), true);
  assert.equal(existsSync("app/(account)/account/loading.tsx"), true);
  for (const path of [
    "app/(account)/account/orders/loading.tsx",
    "app/(account)/account/orders/[orderId]/loading.tsx",
    "app/(account)/account/wishlist/loading.tsx",
    "app/(account)/account/profile/loading.tsx",
    "app/(account)/account/addresses/loading.tsx",
  ]) assert.equal(existsSync(path), true, `${path} should have a loading boundary`);
});

test("global and storefront brand loaders are preserved and store header data is isolated behind Suspense", () => {
  assert.match(globalLoading, /LoadingScreen/);
  assert.match(storeLoading, /LoadingScreen\s+fullScreen=\{false\}/);
  assert.match(storeLayout, /<Suspense fallback={<HeaderFallback \/>}><Header \/><\/Suspense>/);
});

test("navigation feedback uses Link status only inside links and leaves toggles alone", () => {
  assert.doesNotMatch(nav, /useLinkStatus|LoaderCircle|LinkPendingIndicator/);
  assert.doesNotMatch(mobileNav, /useLinkStatus|LoaderCircle|LinkPendingIndicator/);
  assert.match(transitionBoundary, /document\.addEventListener\("click", onClickCapture, true\)/);
  assert.match(transitionBoundary, /setPending\(\{ from, destination: target \}\)/);
  assert.match(transitionBoundary, /onPopState/);
  assert.match(transitionBoundary, /onHashChange/);
  assert.match(transitionBoundary, /NavigationCompletionObserver/);
  assert.match(transitionBoundary, /destination\.origin !== window\.location\.origin/);
  assert.match(transitionBoundary, /target === from/);
  assert.doesNotMatch(productCard, /ProductCardNavigationFeedback|navigationPending|useLinkStatus/);
  assert.match(nav, /onClick=\{onToggle\}/);
  assert.match(mobileNav, /setIsExpanded\(\(prev\) => !prev\)/);
});

test("loading animations respect reduced motion", () => {
  const globals = readFileSync("app/globals.css", "utf8");
  const screen = readFileSync("components/shared/LoadingScreen.tsx", "utf8");
  const detail = readFileSync("components/layout/StorefrontLoadingSkeletons.tsx", "utf8");
  assert.match(globals, /prefers-reduced-motion:\s*reduce/);
  assert.match(screen, /motion-reduce:animate-none/);
  assert.match(detail, /motion-safe:animate-pulse/);
});
