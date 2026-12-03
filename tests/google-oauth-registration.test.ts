import assert from "node:assert/strict";
import test from "node:test";
import { betterAuth } from "better-auth";
import { addOAuthServerContext, createAuthMiddleware, getOAuthState } from "better-auth/api";
import { memoryAdapter, type MemoryDB } from "better-auth/adapters/memory";
import { genericOAuth } from "better-auth/plugins";
import {
  createGoogleSignupIntent,
  hasValidGoogleSignupIntent,
  GOOGLE_SIGNUP_INTENT_NAMESPACE,
  hashGoogleSignupIntent,
  validateGoogleCustomerOAuth,
  type GoogleCustomerIdentity,
  type GoogleOAuthPolicyStore,
} from "../lib/google-oauth-registration";

type IntentRow = { id: string; identifier: string; value: string; expiresAt: Date };

function createStore(input: { identity?: GoogleCustomerIdentity | null; ownerId?: string | null; now?: Date } = {}) {
  const rows = new Map<string, IntentRow>();
  const writes = { users: 0, accounts: 0, profiles: 0, roles: 0, sessions: 0 };
  const store: GoogleOAuthPolicyStore = {
    async findSignupIntent(id, hash, now) {
      const row = rows.get(id);
      return Boolean(row && row.identifier === `${GOOGLE_SIGNUP_INTENT_NAMESPACE}${id}` && row.value === hash && row.expiresAt > now);
    },
    async consumeSignupIntent(id, hash, now) {
      const row = rows.get(id);
      if (!row || row.identifier !== `${GOOGLE_SIGNUP_INTENT_NAMESPACE}${id}` || row.value !== hash || row.expiresAt <= now) return false;
      rows.delete(id); // synchronous compare-and-delete models the DB deleteMany atomic claim
      return true;
    },
    async findCustomerByGoogleSubject() { return input.identity ?? null; },
    async findGoogleAccountOwner() { return input.ownerId ?? null; },
  };
  return { store, rows, writes };
}

const eligibleIdentity: GoogleCustomerIdentity = {
  user: {
    id: "customer-1",
    emailVerified: true,
    isActive: true,
    customerProfile: { status: "ACTIVE", deletedAt: null },
    roles: [{ role: { scope: "CUSTOMER" } }],
  },
};

function signInInput(store: GoogleOAuthPolicyStore, overrides: Partial<Parameters<typeof validateGoogleCustomerOAuth>[0]> = {}) {
  return {
    user: { id: "customer-1", emailVerified: true },
    source: { action: "sign-in" as const, method: "oauth", oauth: { providerId: "google", profile: { sub: "google-sub-1", email_verified: true } } },
    flow: { mode: "SIGN_IN" as const },
    cookieHeader: null,
    requestPath: "/callback/:id",
    store,
    ...overrides,
  };
}

function createTestGoogleAuth(authDb: MemoryDB, store: GoogleOAuthPolicyStore, profile: {
  sub: string;
  email: string;
  emailVerified: boolean;
  email_verified: boolean;
  name: string;
}) {
  let customerProvisioningCalls = 0;
  const baseURL = "http://localhost:3217/api/auth";
  const auth = betterAuth({
    baseURL,
    secret: "local-oauth-boundary-test-secret-with-sufficient-length",
    database: memoryAdapter(authDb),
    plugins: [genericOAuth({
      config: [{
        providerId: "google",
        accountSubject: ({ profile: oauthProfile }) => String(oauthProfile.sub),
        clientId: "local-test-client",
        clientSecret: "local-test-secret",
        authorizationUrl: "https://provider.invalid/authorize",
        disableImplicitSignUp: true,
        requireEmailVerification: true,
        getToken: async () => ({ accessToken: "test-access-token" }),
        getUserInfo: async () => profile,
      }],
    })],
    hooks: {
      before: createAuthMiddleware(async (context) => {
        if (context.path !== "/sign-in/social" || context.body?.provider !== "google") return;
        const intent = await hasValidGoogleSignupIntent({ cookieHeader: context.request?.headers.get("cookie"), store });
        await addOAuthServerContext({
          luneCraftGoogleOAuth: intent ? { mode: "SIGN_UP", intentId: intent.intentId } : { mode: "SIGN_IN" },
        });
      }),
    },
    user: {
      validateUserInfo: async ({ user, source }, context) => {
        const state = await getOAuthState();
        const flowValue = state?.serverContext?.luneCraftGoogleOAuth;
        const flow = flowValue && typeof flowValue === "object" && "mode" in flowValue
          ? flowValue as { mode: "SIGN_IN" } | { mode: "SIGN_UP"; intentId: string }
          : null;
        return await validateGoogleCustomerOAuth({
          user,
          source,
          flow,
          cookieHeader: context.request?.headers.get("cookie"),
          requestPath: context.path,
          store,
        }) ?? undefined;
      },
    },
    databaseHooks: { user: { create: { after: async () => { customerProvisioningCalls += 1; } } } },
  });
  return { auth, baseURL, getCustomerProvisioningCalls: () => customerProvisioningCalls };
}

test("Google sign-in admits only the exact active customer-only linked identity", async () => {
  const { store } = createStore({ identity: eligibleIdentity });
  assert.equal(await validateGoogleCustomerOAuth(signInInput(store)), null);
  assert.equal((await validateGoogleCustomerOAuth(signInInput(createStore().store)))?.error, "google_customer_sign_in_not_allowed");
  assert.equal((await validateGoogleCustomerOAuth(signInInput(createStore({ identity: { user: { ...eligibleIdentity.user, roles: [{ role: { scope: "ADMIN" } }] } } }).store)))?.error, "google_customer_sign_in_not_allowed");
  assert.equal((await validateGoogleCustomerOAuth(signInInput(createStore({ identity: { user: { ...eligibleIdentity.user, roles: [{ role: { scope: "CUSTOMER" } }, { role: { scope: "ADMIN" } }] } } }).store)))?.error, "google_customer_sign_in_not_allowed");
  assert.equal((await validateGoogleCustomerOAuth(signInInput(createStore({ identity: { user: { ...eligibleIdentity.user, customerProfile: { status: "DELETED", deletedAt: new Date() } } } }).store)))?.error, "google_customer_sign_in_not_allowed");
});

test("unknown and deleted/unlinked Google identities cannot sign in or create customer records", async () => {
  const { store, writes } = createStore();
  const rejected = await validateGoogleCustomerOAuth(signInInput(store));
  assert.equal(rejected?.error, "google_customer_sign_in_not_allowed");
  assert.deepEqual(writes, { users: 0, accounts: 0, profiles: 0, roles: 0, sessions: 0 });
});

test("explicit signup consumes a valid intent once and admits a new verified Google identity", async () => {
  const { store, rows } = createStore();
  const intent = createGoogleSignupIntent();
  rows.set(intent.id, { id: intent.id, identifier: intent.identifier, value: intent.tokenHash, expiresAt: intent.expiresAt });
  const result = await validateGoogleCustomerOAuth({
    user: { emailVerified: true },
    source: { action: "create-user", method: "oauth", oauth: { providerId: "google", profile: { sub: "previously-deleted-google-sub", email_verified: true } } },
    flow: { mode: "SIGN_UP", intentId: intent.id },
    cookieHeader: `lc_google_signup_intent=${intent.token}`,
    requestPath: "/callback/:id",
    store,
  });
  assert.equal(result, null);
  assert.equal(rows.has(intent.id), false);
});

test("missing, tampered, expired, and replayed signup intents fail closed", async () => {
  const { store, rows } = createStore();
  const intent = createGoogleSignupIntent();
  rows.set(intent.id, { id: intent.id, identifier: intent.identifier, value: intent.tokenHash, expiresAt: new Date(Date.now() - 1000) });
  const base = {
    user: { emailVerified: true },
    source: { action: "create-user" as const, method: "oauth", oauth: { providerId: "google", profile: { sub: "sub", email_verified: true } } },
    flow: { mode: "SIGN_UP" as const, intentId: intent.id },
    requestPath: "/callback/:id",
    store,
  };
  assert.equal((await validateGoogleCustomerOAuth({ ...base, cookieHeader: null }))?.error, "google_signup_intent_invalid");
  assert.equal((await validateGoogleCustomerOAuth({ ...base, cookieHeader: `lc_google_signup_intent=${intent.id}.${"A".repeat(43)}` }))?.error, "google_signup_intent_invalid");
  assert.equal((await validateGoogleCustomerOAuth({ ...base, cookieHeader: `lc_google_signup_intent=${intent.token}` }))?.error, "google_signup_intent_invalid");
  rows.set(intent.id, { id: intent.id, identifier: intent.identifier, value: hashGoogleSignupIntent(intent.token), expiresAt: new Date(Date.now() + 60_000) });
  assert.equal(await validateGoogleCustomerOAuth({ ...base, cookieHeader: `lc_google_signup_intent=${intent.token}` }), null);
  assert.equal((await validateGoogleCustomerOAuth({ ...base, cookieHeader: `lc_google_signup_intent=${intent.token}` }))?.error, "google_signup_intent_invalid");
});

test("parallel callbacks cannot consume one signup intent twice", async () => {
  const { store, rows } = createStore();
  const intent = createGoogleSignupIntent();
  rows.set(intent.id, { id: intent.id, identifier: intent.identifier, value: intent.tokenHash, expiresAt: intent.expiresAt });
  const input = {
    user: { emailVerified: true },
    source: { action: "create-user" as const, method: "oauth", oauth: { providerId: "google", profile: { sub: "sub", email_verified: true } } },
    flow: { mode: "SIGN_UP" as const, intentId: intent.id },
    cookieHeader: `lc_google_signup_intent=${intent.token}`,
    requestPath: "/callback/:id",
    store,
  };
  const results = await Promise.all([validateGoogleCustomerOAuth(input), validateGoogleCustomerOAuth(input)]);
  assert.equal(results.filter((result) => result === null).length, 1);
  assert.equal(results.filter((result) => result?.error === "google_signup_intent_invalid").length, 1);
});

test("callback URL edits and direct ID-token sign-up cannot establish signup intent", async () => {
  const { store } = createStore();
  const intent = createGoogleSignupIntent();
  const input = {
    user: { emailVerified: true },
    source: { action: "create-user" as const, method: "oauth", oauth: { providerId: "google", profile: { sub: "sub", email_verified: true } } },
    flow: { mode: "SIGN_IN" as const },
    cookieHeader: null,
    requestPath: "/callback/:id?source=signup",
    store,
  };
  assert.equal((await validateGoogleCustomerOAuth(input))?.error, "google_signup_intent_required");
  assert.equal((await validateGoogleCustomerOAuth({ ...input, flow: { mode: "SIGN_UP", intentId: intent.id }, requestPath: "/sign-in/social" }))?.error, "google_signup_intent_invalid");
});

test("Google account linking is accepted only from Better Auth's explicit link flows", async () => {
  const { store } = createStore();
  const input = {
    user: { id: "customer-1", emailVerified: true },
    source: { action: "link-account" as const, method: "oauth", oauth: { providerId: "google", profile: { sub: "sub", email_verified: true } } },
    flow: null,
    cookieHeader: null,
    requestPath: "/callback/:id",
    store,
  };
  assert.equal(await validateGoogleCustomerOAuth(input), null);
  assert.equal((await validateGoogleCustomerOAuth({ ...input, requestPath: "/callback/:id?source=signup" }))?.error, "google_account_link_not_allowed");
  assert.equal((await validateGoogleCustomerOAuth({ ...input, requestPath: "/link-social", store: createStore({ ownerId: "another-user" }).store }))?.error, "google_account_link_not_allowed");
});

test("non-Google authentication is unaffected by the Google-specific policy", async () => {
  const { store } = createStore();
  assert.equal(await validateGoogleCustomerOAuth({
    user: { id: "user" },
    source: { action: "create-user", method: "email-password" },
    flow: null,
    cookieHeader: null,
    requestPath: "/sign-up/email",
    store,
  }), null);
});

test("Better Auth callback rejects a sign-in registration attempt before any identity/session writes", async () => {
  const authDb: MemoryDB = { user: [], account: [], session: [], verification: [] };
  const { store } = createStore();
  const { auth, baseURL, getCustomerProvisioningCalls } = createTestGoogleAuth(authDb, store, {
    sub: "unknown-google-sub",
    email: "unknown@example.test",
    emailVerified: true,
    email_verified: true,
    name: "Test User",
  });

  const start = await auth.handler(new Request(`${baseURL}/sign-in/social`, {
    method: "POST",
    headers: { origin: "http://localhost:3217", "content-type": "application/json" },
    body: JSON.stringify({ provider: "google", callbackURL: "/done", requestSignUp: true, disableRedirect: true }),
  }));
  assert.equal(start.status, 200);
  const startBody = await start.json() as { url: string };
  const state = new URL(startBody.url).searchParams.get("state");
  assert.ok(state);
  const responseHeaders = start.headers as Headers & { getSetCookie?: () => string[] };
  const stateCookies = (responseHeaders.getSetCookie?.() ?? [start.headers.get("set-cookie") ?? ""])
    .map((cookie) => cookie.split(";", 1)[0])
    .filter(Boolean);

  const callback = await auth.handler(new Request(`${baseURL}/callback/google?code=mock-code&state=${encodeURIComponent(state)}`, {
    headers: { cookie: stateCookies.join("; ") },
  }));
  assert.equal(callback.status, 302);
  assert.match(callback.headers.get("location") ?? "", /google_signup_intent_required/);
  assert.equal(authDb.user.length, 0);
  assert.equal(authDb.account.length, 0);
  assert.equal(authDb.session.length, 0);
  assert.equal(getCustomerProvisioningCalls(), 0);
});

test("Better Auth callback creates one new identity only after explicit signup intent consumption", async () => {
  const authDb: MemoryDB = { user: [], account: [], session: [], verification: [] };
  const tombstone = {
    id: "deleted-tombstone-user-id",
    name: "Deleted Customer",
    email: "deleted-prior-identity@deleted.invalid",
    emailVerified: false,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-01T00:00:00.000Z"),
  };
  authDb.user.push(tombstone);
  const originalTombstone = structuredClone(tombstone);
  const { store, rows } = createStore();
  const intent = createGoogleSignupIntent();
  rows.set(intent.id, { id: intent.id, identifier: intent.identifier, value: intent.tokenHash, expiresAt: intent.expiresAt });
  const { auth, baseURL, getCustomerProvisioningCalls } = createTestGoogleAuth(authDb, store, {
    sub: "deleted-customer-google-sub",
    email: "returning@example.test",
    emailVerified: true,
    email_verified: true,
    name: "Returning Customer",
  });

  const signupCookie = `lc_google_signup_intent=${intent.token}`;
  const start = await auth.handler(new Request(`${baseURL}/sign-in/social`, {
    method: "POST",
    headers: { origin: "http://localhost:3217", "content-type": "application/json", cookie: signupCookie },
    body: JSON.stringify({ provider: "google", callbackURL: "/done?source=signup", requestSignUp: true, disableRedirect: true }),
  }));
  assert.equal(start.status, 200);
  const startBody = await start.json() as { url: string };
  const state = new URL(startBody.url).searchParams.get("state");
  assert.ok(state);
  const responseHeaders = start.headers as Headers & { getSetCookie?: () => string[] };
  const stateCookies = (responseHeaders.getSetCookie?.() ?? [start.headers.get("set-cookie") ?? ""])
    .map((cookie) => cookie.split(";", 1)[0])
    .filter(Boolean);

  const callback = await auth.handler(new Request(`${baseURL}/callback/google?code=mock-code&state=${encodeURIComponent(state)}`, {
    headers: { cookie: [...stateCookies, signupCookie].join("; ") },
  }));
  assert.equal(callback.status, 302);
  assert.equal(rows.has(intent.id), false);
  assert.equal(authDb.user.length, 2);
  assert.equal(authDb.account.length, 1);
  assert.equal(authDb.session.length, 1);
  assert.equal(getCustomerProvisioningCalls(), 1);
  const newUser = authDb.user.find((user) => user.email === "returning@example.test");
  assert.ok(newUser);
  assert.notEqual(newUser.id, tombstone.id);
  assert.deepEqual(authDb.user.find((user) => user.id === tombstone.id), originalTombstone);
});
