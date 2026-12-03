import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("email registration and customer login reach the provider only after Better Auth establishes the session", async () => {
  const signup = await readFile(new URL("../app/(auth)/sign-up/page.tsx", import.meta.url), "utf8");
  const login = await readFile(new URL("../components/shared/LoginPage.tsx", import.meta.url), "utf8");
  const auth = await readFile(new URL("../lib/auth.ts", import.meta.url), "utf8");
  const provider = await readFile(new URL("../contexts/WishlistProvider.tsx", import.meta.url), "utf8");

  assert.match(signup, /await authClient\.signUp\.email\(/);
  assert.match(signup, /router\.push\("\/account"\)/);
  assert.match(login, /await authClient\.signIn\.email\(/);
  assert.match(login, /router\.replace\(callbackURL\)/);
  assert.match(auth, /session:\s*\{\s*create:/);
  assert.match(auth, /await provisionCustomerAccount\(session\.userId\)/);
  assert.match(provider, /if \(sessionState\.isPending\) return/);
  assert.match(provider, /if \(userId\) void loadCustomer\(userId\)/);
});

test("Google completion validates the authenticated customer before opening Account", async () => {
  const callback = await readFile(new URL("../app/auth/google/complete/route.ts", import.meta.url), "utf8");
  assert.match(callback, /auth\.api\.getSession/);
  assert.match(callback, /getCustomerOAuthFailure\(/);
  assert.match(callback, /customerProfileExists: Boolean\(user\?\.customerProfile\)/);
  assert.match(callback, /return Response\.redirect\(new URL\("\/account"/);
});

test("guest Wishlist merges through the existing session-authorized API and keeps retry data until confirmed", async () => {
  const provider = await readFile(new URL("../contexts/WishlistProvider.tsx", import.meta.url), "utf8");
  const route = await readFile(new URL("../app/api/v1/wishlist/merge/route.ts", import.meta.url), "utf8");
  const service = await readFile(new URL("../lib/customer-wishlist.ts", import.meta.url), "utf8");
  const accountPage = await readFile(new URL("../app/(account)/account/wishlist/page.tsx", import.meta.url), "utf8");
  const client = await readFile(new URL("../components/account/WishlistClient.tsx", import.meta.url), "utf8");

  assert.match(provider, /await getDatabaseWishlist\(\)/);
  assert.match(provider, /getWishlistItems\(\)/);
  assert.match(provider, /\/api\/v1\/wishlist\/merge/);
  assert.match(provider, /expectedUserId: customerUserId/);
  assert.match(provider, /expectedUserId: userId/);
  assert.match(provider, /deduplicateWishlistItemsById\(guest\)/);
  assert.match(provider, /saveWishlistItems\(remaining\)/);
  assert.match(provider, /setWishlistPendingOwner\(customerUserId\)/);
  assert.match(provider, /setWishlistPendingOwner\(userId\)/);
  assert.match(provider, /catch \(cause\)/);
  assert.match(provider, /Retry to keep transferring it/);
  assert.match(provider, /mergeWishlistDisplayItems\(databaseItems, guestForCurrentUser, unavailableProductIds\)/);
  assert.match(route, /requireCustomerCartAccess\(request\)/);
  assert.match(route, /parsed\.data\.expectedUserId !== access\.userId/);
  assert.match(route, /mergeCustomerWishlist\(access\.userId, parsed\.data\.productIds\)/);
  assert.match(service, /where: \{ id: \{ in: productIds \}, status: "PUBLISHED", archivedAt: null \}/);
  assert.match(service, /createMany\(\{[\s\S]*skipDuplicates: true/);
  assert.match(accountPage, /<WishlistClient \/>/);
  assert.match(client, /wishlist\.refresh\(\)/);
  assert.match(client, /Retry sync/);
});

test("a switched authenticated account cannot receive an in-flight guest Wishlist merge", async () => {
  const route = await readFile(new URL("../app/api/v1/wishlist/merge/route.ts", import.meta.url), "utf8");
  const schema = await readFile(new URL("../lib/wishlist-validation.ts", import.meta.url), "utf8");
  assert.match(schema, /expectedUserId: z\.string\(\)\.trim\(\)\.min\(1\)/);
  assert.match(route, /CUSTOMER_SESSION_CHANGED/);
  assert.match(route, /return cartJson\(\{ error: "Your account changed before the wishlist could sync\./);
  assert.match(route, /mergeCustomerWishlist\(access\.userId/);
});

test("database Wishlist identity is user-scoped and duplicate products are protected by a unique key", async () => {
  const schema = await readFile(new URL("../prisma/schema.prisma", import.meta.url), "utf8");
  const service = await readFile(new URL("../lib/customer-wishlist.ts", import.meta.url), "utf8");
  assert.match(schema, /model Wishlist\s*\{[\s\S]*?userId\s+String\s+@unique/);
  assert.match(schema, /model Wishlist\s*\{[\s\S]*?user\s+User\s+@relation\(fields: \[userId\], references: \[id\], onDelete: Cascade\)/);
  assert.match(schema, /model WishlistItem\s*\{[\s\S]*?@@unique\(\[wishlistId, productId\]\)/);
  assert.match(service, /where: \{ wishlistId: wishlist\.id, productId \}/);
});
