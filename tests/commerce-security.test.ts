import assert from "node:assert/strict";
import test from "node:test";
import { getCheckoutConfig } from "../lib/checkout-config";
import { getGoogleAccountLinkingOptions, getGoogleOAuthConfig, hasPartialGoogleOAuthConfig } from "../lib/google-oauth-config";
import { acquireOAuthRequest, getCustomerOAuthErrorMessage, getCustomerOAuthFailure, getGoogleAuthorizationUrl } from "../lib/google-oauth-flow";
import { canDeleteCustomerAccount, createCustomerTombstoneIdentity } from "../lib/customer-deletion-policy";
import { checkoutRequestSchema } from "../lib/checkout-validation";
import { canRecoverGuestOrderAccess, createGuestOrderToken, hashGuestOrderToken, isGuestOrderProofFormatValid, isGuestOrderProofUsable, isGuestOrderViewUsable } from "../lib/guest-order-access";
import { addWishlistItemSchema, canRetryWishlistMergeForAccount, deduplicateWishlistItemsById, mergeWishlistDisplayItems, mergeWishlistSchema } from "../lib/wishlist-validation";
import { evaluateRateLimit, getClientIpForRateLimit, GUEST_RATE_LIMIT_POLICIES, guestRateLimitKeyHash } from "../lib/guest-order-rate-limit-policy";
import { withSerializableRetry } from "../lib/serializable-retry";
import { checkoutIdempotencyKey, checkoutRequestHash, isCheckoutRequestReplay } from "../lib/checkout-idempotency";

test("checkout configuration requires only explicit shipping and never requires tax settings", () => {
  assert.equal(getCheckoutConfig({}), null);
  assert.deepEqual(getCheckoutConfig({ CHECKOUT_SHIPPING_AMOUNT: "0.00" }), { shippingAmount: "0.00" });
  assert.deepEqual(getCheckoutConfig({ CHECKOUT_SHIPPING_AMOUNT: "4.50" }), { shippingAmount: "4.50" });
  assert.equal(getCheckoutConfig({ CHECKOUT_SHIPPING_AMOUNT: "-1" }), null);
});

test("Google OAuth configuration requires both credentials and never accepts partial setup", () => {
  assert.equal(getGoogleOAuthConfig({}), null);
  assert.equal(hasPartialGoogleOAuthConfig({ GOOGLE_CLIENT_ID: "id" }), true);
  assert.equal(getGoogleOAuthConfig({ GOOGLE_CLIENT_ID: "id" }), null);
  assert.deepEqual(getGoogleOAuthConfig({ GOOGLE_CLIENT_ID: " id ", GOOGLE_CLIENT_SECRET: " secret " }), { clientId: "id", clientSecret: "secret" });
  assert.equal(hasPartialGoogleOAuthConfig({ GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "secret" }), false);
});

test("Google OAuth redirect uses only a valid HTTPS authorization URL", () => {
  assert.equal(getGoogleAuthorizationUrl("https://accounts.google.com/o/oauth2/auth?state=mock"), "https://accounts.google.com/o/oauth2/auth?state=mock");
  assert.equal(getGoogleAuthorizationUrl(null), null);
  assert.equal(getGoogleAuthorizationUrl(""), null);
  assert.equal(getGoogleAuthorizationUrl("javascript:alert(1)"), null);
  assert.equal(getGoogleAuthorizationUrl("http://accounts.google.test/authorize"), null);
});

test("Google OAuth request lock blocks duplicate starts and releases for retry", () => {
  const lock = { current: false };
  assert.equal(acquireOAuthRequest(lock), true);
  assert.equal(acquireOAuthRequest(lock), false);
  lock.current = false;
  assert.equal(acquireOAuthRequest(lock), true);
});

test("Google OAuth eligibility rejects Admin, inactive, blocked, and non-customer accounts", () => {
  const customer = { userExists: true, emailVerified: true, isActive: true, customerProfileExists: true, scopes: ["CUSTOMER"] as const, status: "ACTIVE" as const };
  assert.equal(getCustomerOAuthFailure(customer), null);
  assert.equal(getCustomerOAuthFailure({ ...customer, emailVerified: false }), "email_not_verified");
  assert.equal(getCustomerOAuthFailure({ ...customer, scopes: ["ADMIN"] }), "admin");
  assert.equal(getCustomerOAuthFailure({ ...customer, scopes: ["CUSTOMER", "ADMIN"] }), "admin");
  assert.equal(getCustomerOAuthFailure({ ...customer, isActive: false }), "inactive");
  assert.equal(getCustomerOAuthFailure({ ...customer, status: "BLOCKED" }), "blocked");
  assert.equal(getCustomerOAuthFailure({ ...customer, status: "DELETED", isActive: false, emailVerified: false }), "deleted");
  assert.equal(getCustomerOAuthFailure({ ...customer, customerProfileExists: false }), "provisioning");
  assert.equal(getCustomerOAuthFailure({ ...customer, scopes: [] }), "not_customer");
  assert.equal(getCustomerOAuthFailure({ ...customer, userExists: false }), "not_customer");
});

test("customer account deletion is restricted to active customer-only non-protected accounts", () => {
  const eligible = { isActive: true, isProtectedSuperAdmin: false, scopes: ["CUSTOMER"] as const, customerStatus: "ACTIVE" as const };
  assert.equal(canDeleteCustomerAccount(eligible), true);
  assert.equal(canDeleteCustomerAccount({ ...eligible, customerStatus: "DELETED" }), false);
  assert.equal(canDeleteCustomerAccount({ ...eligible, customerStatus: "BLOCKED" }), true);
  assert.equal(canDeleteCustomerAccount({ ...eligible, scopes: ["CUSTOMER", "ADMIN"] }), false);
  assert.equal(canDeleteCustomerAccount({ ...eligible, isProtectedSuperAdmin: true }), false);
  assert.equal(canDeleteCustomerAccount({ ...eligible, isActive: false }), false);
});

test("account deletion produces a non-reversible anonymized identity", () => {
  const first = createCustomerTombstoneIdentity("customer-id");
  assert.deepEqual(first, { name: "Deleted Customer", email: createCustomerTombstoneIdentity("customer-id").email, emailVerified: false, image: null, isActive: false });
  assert.match(first.email, /^deleted-[a-f0-9]{64}@deleted\.invalid$/);
  assert.notEqual(first.email, "customer@example.test");
});

test("Google OAuth callback errors map to safe messages without echoing provider text", () => {
  assert.match(getCustomerOAuthErrorMessage("access_denied") ?? "", /cancelled/);
  assert.match(getCustomerOAuthErrorMessage("EMAIL_NOT_VERIFIED") ?? "", /Verify your Google email/);
  assert.match(getCustomerOAuthErrorMessage("account_not_linked") ?? "", /link Google from Account settings/);
  assert.match(getCustomerOAuthErrorMessage("sensitive-server-error") ?? "", /could not be completed/);
  assert.equal(getCustomerOAuthErrorMessage(null), null);
});

test("Google account linking stays explicit and requires matching verified email", () => {
  assert.deepEqual(getGoogleAccountLinkingOptions(true), {
    enabled: true,
    trustedProviders: ["google"],
    disableImplicitLinking: true,
    requireLocalEmailVerified: true,
    allowDifferentEmails: false,
  });
  assert.deepEqual(getGoogleAccountLinkingOptions(false), {
    enabled: true,
    disableImplicitLinking: true,
    requireLocalEmailVerified: true,
    allowDifferentEmails: false,
  });
});

test("checkout request validates line identity and caps", () => {
  const base = { idempotencyKey: "97bf7932-3220-4f78-9c2e-99bcb9d638f3", contactName: "Test Customer", contactEmail: "test@example.com", contactPhone: "+880123456789", shipping: { name: "Test Customer", phone: "+880123456789", country: "Bangladesh", city: "Dhaka", postalCode: "1200", addressLine1: "1 Main Road" } };
  const variantId = "4b2c913c-42b8-4fd1-8f4e-f8592b47de2f";
  assert.equal(checkoutRequestSchema.safeParse({ ...base, items: [{ variantId, quantity: 1 }] }).success, true);
  assert.equal(checkoutRequestSchema.safeParse({ ...base, items: [{ variantId, quantity: 101 }] }).success, false);
  assert.equal(checkoutRequestSchema.safeParse({ ...base, items: [{ variantId, quantity: 1 }, { variantId, quantity: 2 }] }).success, false);
});

test("guest order access stores a one-way hash and enforces expiry, consumption, and revocation", () => {
  const access = createGuestOrderToken();
  assert.notEqual(access.token, access.hash);
  assert.equal(isGuestOrderProofFormatValid(access.token), true);
  assert.equal(isGuestOrderProofFormatValid(`${access.token}x`), false);
  assert.equal(hashGuestOrderToken(access.token), access.hash);
  const future = new Date(Date.now() + 60_000);
  const past = new Date(Date.now() - 60_000);
  assert.equal(isGuestOrderProofUsable({ expiresAt: future, consumedAt: null, revokedAt: null }), true);
  assert.equal(isGuestOrderProofUsable({ expiresAt: past, consumedAt: null, revokedAt: null }), false);
  assert.equal(isGuestOrderProofUsable({ expiresAt: future, consumedAt: new Date(), revokedAt: null }), false);
  assert.equal(isGuestOrderViewUsable({ expiresAt: future, revokedAt: null }), true);
  assert.equal(isGuestOrderViewUsable({ expiresAt: future, revokedAt: new Date() }), false);
});

test("guest order recovery requires the same active guest-session owner", () => {
  assert.equal(canRecoverGuestOrderAccess({ orderUserId: null, orderGuestSessionId: "guest-session-1", sessionId: "guest-session-1" }), true);
  assert.equal(canRecoverGuestOrderAccess({ orderUserId: "customer-1", orderGuestSessionId: null, sessionId: "guest-session-1" }), false);
  assert.equal(canRecoverGuestOrderAccess({ orderUserId: null, orderGuestSessionId: "guest-session-1", sessionId: "guest-session-2" }), false);
});

test("failed wishlist sync remains bound to its originating account across account switches", () => {
  assert.equal(canRetryWishlistMergeForAccount(null, "customer-a"), true);
  assert.equal(canRetryWishlistMergeForAccount("customer-a", "customer-a"), true);
  assert.equal(canRetryWishlistMergeForAccount("customer-a", "customer-b"), false);
});

test("wishlist merge keeps existing customer items, avoids duplicates, and marks unavailable guest products", () => {
  const server = [
    { id: "existing", productId: "existing", title: "Existing", isAvailable: true },
    { id: "already-saved", productId: "already-saved", title: "Already saved", isAvailable: true },
  ];
  const guest = [
    { id: "already-saved", title: "Guest duplicate" },
    { id: "new-item", title: "New item" },
    { id: "removed-product", title: "Removed product" },
  ];
  const displayed = mergeWishlistDisplayItems(server, guest, ["removed-product"]);
  assert.deepEqual(displayed.map(({ id }) => id), ["existing", "already-saved", "new-item", "removed-product"]);
  assert.equal(displayed.find(({ id }) => id === "new-item")?.isAvailable, true);
  assert.equal(displayed.find(({ id }) => id === "removed-product")?.isAvailable, false);
});

test("guest Wishlist payload deduplicates product identity without changing its merge identity", () => {
  const guestItems = [
    { id: "product-a", title: "First copy" },
    { id: "product-a", title: "Duplicate copy" },
    { id: "product-b", title: "Another product" },
  ];
  assert.deepEqual(deduplicateWishlistItemsById(guestItems), [guestItems[0], guestItems[2]]);
});

test("guest order rate limits bound proof guessing per order and per client", async () => {
  const now = new Date("2026-11-29T00:00:00.000Z");
  const buckets = new Map<string, { hitCount: number; expiresAt: Date }>();
  const increment = async (key: string, windowMs: number, at: Date) => {
    const current = buckets.get(key);
    const state = !current || current.expiresAt <= at
      ? { hitCount: 1, expiresAt: new Date(at.getTime() + windowMs) }
      : { hitCount: current.hitCount + 1, expiresAt: current.expiresAt };
    buckets.set(key, state);
    return state;
  };
  for (let attempt = 0; attempt < GUEST_RATE_LIMIT_POLICIES["proof-redemption"].orderLimit!; attempt += 1) {
    assert.equal((await evaluateRateLimit({ operation: "proof-redemption", ip: "203.0.113.1", orderNumber: "LC-0123456789AB", now, increment })).allowed, true);
  }
  const blocked = await evaluateRateLimit({ operation: "proof-redemption", ip: "203.0.113.1", orderNumber: "LC-0123456789AB", now, increment });
  assert.deepEqual(blocked, { allowed: false, retryAfterSeconds: 900 });
  assert.notEqual(guestRateLimitKeyHash("proof-redemption", "ip", "203.0.113.1"), "203.0.113.1");
});

test("production guest rate limiting fails closed without a valid trusted proxy address", () => {
  assert.equal(getClientIpForRateLimit(new Request("https://shop.example", { headers: { "x-real-ip": "203.0.113.8" } }), true), "203.0.113.8");
  assert.equal(getClientIpForRateLimit(new Request("https://shop.example"), true), null);
  assert.equal(getClientIpForRateLimit(new Request("https://shop.example", { headers: { "x-real-ip": "not-an-ip" } }), true), null);
});

test("checkout retries serialization conflicts but does not retry unrelated errors", async () => {
  let calls = 0;
  const result = await withSerializableRetry(async () => {
    calls += 1;
    if (calls === 1) throw { code: "P2034" };
    return "created-once";
  });
  assert.equal(result, "created-once");
  assert.equal(calls, 2);

  let duplicateCalls = 0;
  const duplicateReplay = await withSerializableRetry(async () => {
    duplicateCalls += 1;
    if (duplicateCalls === 1) throw { code: "P2002" };
    return "existing-order-replayed";
  });
  assert.equal(duplicateReplay, "existing-order-replayed");
  assert.equal(duplicateCalls, 2);

  let failedCalls = 0;
  await assert.rejects(withSerializableRetry(async () => {
    failedCalls += 1;
    throw new Error("unrelated");
  }));
  assert.equal(failedCalls, 1);
});

test("duplicate checkout operation keys resolve to one owner-scoped order identity", () => {
  const keyA = checkoutIdempotencyKey("guest:session-a", "operation-1");
  assert.equal(checkoutIdempotencyKey("guest:session-a", "operation-1"), keyA);
  assert.notEqual(checkoutIdempotencyKey("guest:session-b", "operation-1"), keyA);
  const requestHash = checkoutRequestHash("guest:session-a", "same checkout payload");
  assert.equal(isCheckoutRequestReplay(requestHash, checkoutRequestHash("guest:session-a", "same checkout payload")), true);
  assert.equal(isCheckoutRequestReplay(requestHash, checkoutRequestHash("guest:session-a", "changed checkout payload")), false);
});

test("wishlist validation deduplicates identity and rejects malformed merge input", () => {
  assert.equal(addWishlistItemSchema.safeParse({ productId: "product-1" }).success, true);
  assert.equal(mergeWishlistSchema.safeParse({ productIds: ["product-1", "product-2"], expectedUserId: "customer-a" }).success, true);
  assert.equal(mergeWishlistSchema.safeParse({ productIds: ["product-1", "product-1"], expectedUserId: "customer-a" }).success, false);
  assert.equal(mergeWishlistSchema.safeParse({ productIds: ["x".repeat(50)], expectedUserId: "customer-a" }).success, false);
  assert.equal(mergeWishlistSchema.safeParse({ productIds: ["product-1"] }).success, false);
});
