import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import test from "node:test";
import {
  consumeOneTimeProof,
  isDeletionProofBoundToRequest,
  verifyCurrentPasswordSafely,
} from "../lib/customer-deletion-reauth";
import { createCustomerTombstoneIdentity } from "../lib/customer-deletion-policy";

test("email/password reauthentication delegates verification and rejects safely", async () => {
  let received = false;
  assert.equal(await verifyCurrentPasswordSafely(async () => { received = true; }), true);
  assert.equal(received, true);
  assert.equal(await verifyCurrentPasswordSafely(async () => { throw new Error("invalid credential details"); }), false);
});

test("deletion proof is bound to the exact user and session and must be unexpired", () => {
  const now = new Date("2026-12-02T08:00:00Z");
  const proof = { proofUserId: "customer-a", proofSessionId: "session-a", proofExpiresAt: new Date(now.getTime() + 60_000), userId: "customer-a", sessionId: "session-a", now };
  assert.equal(isDeletionProofBoundToRequest(proof), true);
  assert.equal(isDeletionProofBoundToRequest({ ...proof, userId: "customer-b" }), false);
  assert.equal(isDeletionProofBoundToRequest({ ...proof, sessionId: "session-b" }), false);
  assert.equal(isDeletionProofBoundToRequest({ ...proof, proofExpiresAt: new Date(now.getTime() - 1) }), false);
});

test("one-time proof is consumed once, including concurrent replay attempts", async () => {
  let proofExists = true;
  const consume = () => consumeOneTimeProof(async () => {
    if (!proofExists) return { count: 0 };
    proofExists = false;
    return { count: 1 };
  });
  const results = await Promise.all([consume(), consume()]);
  assert.equal(results.filter(Boolean).length, 1);
});

test("legacy Google OAuth callback cannot issue deletion proof and OTP is the only Google-only path", async () => {
  const callback = await readFile(new URL("../app/api/v1/customer/account/reauth/google/callback/route.ts", import.meta.url), "utf8");
  const googleRoute = await readFile(new URL("../app/api/v1/customer/account/reauth/google/route.ts", import.meta.url), "utf8");
  assert.match(callback, /failedRedirect/);
  assert.match(callback, /customerAccountDeletionChallenge\.deleteMany/);
  assert.doesNotMatch(callback, /customerAccountDeletionProof\.create|verifyGoogleDeletionReauthentication/);
  assert.match(googleRoute, /EMAIL_OTP_REQUIRED/);
});

test("account deletion keeps orders but intentionally removes customer notes and local credentials", async () => {
  const route = await readFile(new URL("../app/api/v1/customer/account/route.ts", import.meta.url), "utf8");
  const accountUi = await readFile(new URL("../components/account/ProfileSettingsClient.tsx", import.meta.url), "utf8");
  const emailReauthRoute = await readFile(new URL("../app/api/v1/customer/account/reauth/email/route.ts", import.meta.url), "utf8");
  const googleReauthRoute = await readFile(new URL("../app/api/v1/customer/account/reauth/google/route.ts", import.meta.url), "utf8");
  const googleCallback = await readFile(new URL("../app/api/v1/customer/account/reauth/google/callback/route.ts", import.meta.url), "utf8");
  assert.match(route, /tx\.session\.deleteMany/);
  assert.match(route, /tx\.account\.deleteMany/);
  assert.match(route, /tx\.customerNote\.deleteMany/);
  assert.match(route, /proofUserId: proof\.userId/);
  assert.match(route, /proofSessionId: proof\.sessionId/);
  assert.doesNotMatch(route, /tx\.order(?:Item)?\.delete/);
  assert.doesNotMatch(route, /tx\.order\.update/);
  assert.match(emailReauthRoute, /auth\.api\.verifyPassword/);
  assert.match(googleReauthRoute, /EMAIL_OTP_REQUIRED/);
  assert.doesNotMatch(googleCallback, /customerAccountDeletionProof\.create/);
  assert.match(accountUi, /Email OTP verifies control of your verified address/);
  assert.match(accountUi, /myaccount\.google\.com\/connections/);
  assert.match(createCustomerTombstoneIdentity("one").email, /^deleted-[a-f0-9]{64}@deleted\.invalid$/);
  assert.notEqual(createCustomerTombstoneIdentity("one").email, createCustomerTombstoneIdentity("two").email);
});

test("Migration 14 preflight pins and verifies successful Migration 13 history and tombstone schema", async () => {
  const migration13 = await readFile(new URL("../prisma/migrations/20261202130000_customer_account_tombstones/migration.sql", import.meta.url), "utf8");
  const preflight14 = await readFile(new URL("../prisma/migrations/20261202140000_customer_account_deletion_reauth/preflight.sql", import.meta.url), "utf8");
  const checksum = createHash("sha256").update(migration13).digest("hex");
  assert.match(preflight14, new RegExp(checksum));
  assert.ok(preflight14.includes("count(*) FROM public._prisma_migrations WHERE migration_name='20261202130000_customer_account_tombstones'"));
  assert.match(preflight14, /finished_at IS NOT NULL AND rolled_back_at IS NULL/);
  assert.match(preflight14, /CustomerStatus/);
  assert.match(preflight14, /deleted_at/);
});

test("Migration 14 postflight excludes PostgreSQL NOT NULL catalog entries and asserts FK column mappings", async () => {
  const postflight14 = await readFile(new URL("../prisma/migrations/20261202140000_customer_account_deletion_reauth/postflight.sql", import.meta.url), "utf8");
  assert.match(postflight14, /contype='f'/);
  assert.match(postflight14, /contype NOT IN \('p','f','n'\)/);
  assert.match(postflight14, /conkey=ARRAY/);
  assert.match(postflight14, /confkey=ARRAY/);
  assert.match(postflight14, /confdeltype='c' AND c\.confupdtype='c'/);
  assert.ok(postflight14.includes("pg_attribute a") && postflight14.includes("NOT a.attnotnull"));
  assert.match(postflight14, /indisunique/);
});
