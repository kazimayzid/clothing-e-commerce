import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  CUSTOMER_DELETION_OTP_MAX_ATTEMPTS,
  CUSTOMER_DELETION_OTP_RESEND_COOLDOWN_SECONDS,
  CUSTOMER_DELETION_OTP_TTL_MS,
  consumeDeletionOtpChallengeOnce,
  generateCustomerDeletionOtp,
  getDeletionOtpSecret,
  getOtpCooldownSeconds,
  hashCustomerDeletionOtp,
  hashCustomerDeletionOtpEmail,
  isDeletionOtpChallengeUsable,
  maskVerifiedEmail,
  sendDeletionOtpWithInvalidation,
  selectDeletionReauthenticationMethod,
  verifyCustomerDeletionOtp,
} from "../lib/customer-deletion-otp";
import { GUEST_RATE_LIMIT_POLICIES, evaluateRateLimit } from "../lib/guest-order-rate-limit-policy";
import { createCustomerDeletionOtpEmail } from "../lib/email-templates";

test("server-side method selection prefers a real password credential for mixed accounts", () => {
  assert.equal(selectDeletionReauthenticationMethod({ emailVerified: true, providerIds: ["credential"] }), "PASSWORD");
  assert.equal(selectDeletionReauthenticationMethod({ emailVerified: true, providerIds: ["google"] }), "EMAIL_OTP");
  assert.equal(selectDeletionReauthenticationMethod({ emailVerified: true, providerIds: ["google", "credential"] }), "PASSWORD");
  assert.equal(selectDeletionReauthenticationMethod({ emailVerified: false, providerIds: ["google"] }), "UNAVAILABLE");
  assert.equal(selectDeletionReauthenticationMethod({ emailVerified: true, providerIds: [] }), "UNAVAILABLE");
});

test("OTP is six digits, HMAC-bound to challenge and secret, and compared safely", () => {
  const code = generateCustomerDeletionOtp();
  assert.match(code, /^\d{6}$/);
  const secret = "a-test-only-secret-with-at-least-32-bytes";
  const hash = hashCustomerDeletionOtp("challenge-a", code, secret);
  assert.match(hash, /^[a-f0-9]{64}$/);
  assert.equal(verifyCustomerDeletionOtp({ challengeId: "challenge-a", submittedOtp: code, storedHash: hash, secret }), true);
  assert.equal(verifyCustomerDeletionOtp({ challengeId: "challenge-b", submittedOtp: code, storedHash: hash, secret }), false);
  assert.equal(verifyCustomerDeletionOtp({ challengeId: "challenge-a", submittedOtp: code, storedHash: hash, secret: `${secret}x` }), false);
  assert.equal(verifyCustomerDeletionOtp({ challengeId: "challenge-a", submittedOtp: "bad", storedHash: hash, secret }), false);
  assert.notEqual(hashCustomerDeletionOtpEmail("Person@example.com", secret), hashCustomerDeletionOtpEmail("other@example.com", secret));
  assert.equal(getDeletionOtpSecret("short"), null);
  assert.equal(getDeletionOtpSecret(secret), secret);
});

test("OTP expiry, resend cooldown, attempts and masked email match policy", () => {
  const createdAt = new Date("2026-12-03T00:00:00.000Z");
  assert.equal(CUSTOMER_DELETION_OTP_TTL_MS, 5 * 60_000);
  assert.equal(CUSTOMER_DELETION_OTP_MAX_ATTEMPTS, 5);
  assert.equal(CUSTOMER_DELETION_OTP_RESEND_COOLDOWN_SECONDS, 60);
  assert.equal(getOtpCooldownSeconds(createdAt, new Date(createdAt.getTime() + 1_000)), 59);
  assert.equal(getOtpCooldownSeconds(createdAt, new Date(createdAt.getTime() + 60_000)), 0);
  assert.equal(maskVerifiedEmail("maya@example.com"), "m***@e***.com");
});

test("challenge usability rejects cross-user, cross-session, wrong-email, expired, consumed and exhausted attempts", () => {
  const now = new Date("2026-12-03T00:00:00.000Z");
  const base = {
    status: "ACTIVE",
    challengeUserId: "user-a",
    challengeSessionId: "session-a",
    challengeEmailHash: "hash-a",
    attempts: 0,
    expiresAt: new Date(now.getTime() + 10_000),
    userId: "user-a",
    sessionId: "session-a",
    emailHash: "hash-a",
    now,
  };
  assert.equal(isDeletionOtpChallengeUsable(base), true);
  assert.equal(isDeletionOtpChallengeUsable({ ...base, userId: "user-b" }), false);
  assert.equal(isDeletionOtpChallengeUsable({ ...base, sessionId: "session-b" }), false);
  assert.equal(isDeletionOtpChallengeUsable({ ...base, emailHash: "hash-b" }), false);
  assert.equal(isDeletionOtpChallengeUsable({ ...base, expiresAt: new Date(now.getTime()) }), false);
  assert.equal(isDeletionOtpChallengeUsable({ ...base, status: "CONSUMED" }), false);
  assert.equal(isDeletionOtpChallengeUsable({ ...base, attempts: 5 }), false);
});

test("atomic OTP challenge consumption permits only one concurrent verifier", async () => {
  let active = true;
  const consume = () => consumeDeletionOtpChallengeOnce(async () => {
    if (!active) return { count: 0 };
    active = false;
    return { count: 1 };
  });
  const results = await Promise.all([consume(), consume()]);
  assert.equal(results.filter(Boolean).length, 1);
});

test("OTP email uses the required subject and does not create URLs containing the code", () => {
  const email = createCustomerDeletionOtpEmail({ to: "verified@example.com", otp: "001204" });
  assert.equal(email.subject, "Verify your LuneCraft account deletion request");
  assert.match(email.text, /Code: 001204/);
  assert.match(email.text, /expires in five minutes/i);
  assert.match(email.text, /Do not share/i);
  assert.doesNotMatch(email.text, /https?:\/\/[^\s]*001204/i);
});

test("mock email delivery failure invalidates the pending challenge and reports failure", async () => {
  let invalidated = false;
  let sent = false;
  const delivered = await sendDeletionOtpWithInvalidation({
    send: async () => { sent = true; throw new Error("mock SMTP failure"); },
    invalidate: async () => { invalidated = true; },
  });
  assert.equal(sent, true);
  assert.equal(invalidated, true);
  assert.equal(delivered, false);
});

test("OTP request and verification use durable per-user and per-IP limits", async () => {
  assert.equal(GUEST_RATE_LIMIT_POLICIES["deletion-otp-request"].userLimit, 3);
  assert.equal(GUEST_RATE_LIMIT_POLICIES["deletion-otp-verify"].userLimit, 10);
  const counts = new Map<string, number>();
  const increment = async (key: string) => {
    const hitCount = (counts.get(key) ?? 0) + 1;
    counts.set(key, hitCount);
    return { hitCount, expiresAt: new Date("2026-12-03T01:00:00Z") };
  };
  const result = await evaluateRateLimit({ operation: "deletion-otp-request", ip: "203.0.113.8", userId: "customer-1", increment });
  assert.equal(result.allowed, true);
  assert.equal(counts.size, 2);
  const requestRoute = await readFile(new URL("../app/api/v1/customer/account/reauth/email-otp/request/route.ts", import.meta.url), "utf8");
  const verifyRoute = await readFile(new URL("../app/api/v1/customer/account/reauth/email-otp/verify/route.ts", import.meta.url), "utf8");
  assert.match(requestRoute, /requireCustomerCartAccess\(request\)/);
  assert.match(requestRoute, /user\.emailVerified/);
  assert.match(requestRoute, /providerId, password/);
  assert.match(requestRoute, /method === "PASSWORD"/);
  assert.doesNotMatch(requestRoute, /request\.json\(\)/);
  assert.match(verifyRoute, /bodySchema = z\.object\(\{ code: z\.string\(\)\.regex\(\/\^\\d\{6\}\$\/\) \}\)\.strict\(\)/);
  assert.match(requestRoute, /"deletion-otp-request"/);
  assert.match(verifyRoute, /"deletion-otp-verify"/);
});

test("OTP endpoints never persist plaintext and proof is issued only after atomic challenge consumption", async () => {
  const requestRoute = await readFile(new URL("../app/api/v1/customer/account/reauth/email-otp/request/route.ts", import.meta.url), "utf8");
  const verifyRoute = await readFile(new URL("../app/api/v1/customer/account/reauth/email-otp/verify/route.ts", import.meta.url), "utf8");
  const schema = await readFile(new URL("../prisma/schema.prisma", import.meta.url), "utf8");
  const migration = await readFile(new URL("../prisma/migrations/20261203100000_customer_deletion_email_otp/migration.sql", import.meta.url), "utf8");
  assert.match(requestRoute, /status: "PENDING_DELIVERY"/);
  assert.match(requestRoute, /sendTransactionalEmail/);
  assert.match(requestRoute, /status: "INVALIDATED"/);
  assert.match(requestRoute, /sendDeletionOtpWithInvalidation/);
  assert.match(requestRoute, /expiresAt: \{ gt: activationTime \}/);
  assert.match(verifyRoute, /updateMany\(\{\s*where:[\s\S]*status: "ACTIVE"[\s\S]*data: \{ status: "CONSUMED"/);
  assert.match(verifyRoute, /sessionId: session\.session\.id/);
  assert.match(verifyRoute, /attempts: \{ lt: CUSTOMER_DELETION_OTP_MAX_ATTEMPTS \}/);
  assert.match(verifyRoute, /updated\.attempts >= CUSTOMER_DELETION_OTP_MAX_ATTEMPTS/);
  assert.ok(verifyRoute.indexOf('data: { status: "CONSUMED"') < verifyRoute.indexOf("customerAccountDeletionProof.create"));
  assert.match(verifyRoute, /sessionId: session\.session\.id/);
  assert.match(verifyRoute, /serializeDeletionProofCookie\(rawProof\)/);
  assert.match(schema, /model CustomerAccountDeletionOtpChallenge/);
  assert.doesNotMatch(schema.match(/model CustomerAccountDeletionOtpChallenge \{[\s\S]*?\n\}/)?.[0] ?? "", /otp\s+String/i);
  assert.match(migration, /"code_hash" CHAR\(64\) NOT NULL/);
  assert.doesNotMatch(migration, /"otp"\s/i);
  assert.match(migration, /one_active_per_user/);
  assert.match(migration, /one_pending_per_user/);
});

test("resend invalidates older challenges and the UI keeps OTP only in component memory", async () => {
  const requestRoute = await readFile(new URL("../app/api/v1/customer/account/reauth/email-otp/request/route.ts", import.meta.url), "utf8");
  const ui = await readFile(new URL("../components/account/ProfileSettingsClient.tsx", import.meta.url), "utf8");
  assert.match(requestRoute, /status: "ACTIVE"\s*\}, data: \{ status: "INVALIDATED"/);
  assert.match(requestRoute, /status: "PENDING_DELIVERY"/);
  assert.match(requestRoute, /expiresAt: \{ lt: new Date\(now\.getTime\(\) - 24 \* 60 \* 60_000\) \}/);
  assert.match(ui, /setOtpCode\(""\)/);
  assert.doesNotMatch(ui, /localStorage|sessionStorage/);
});

test("OTP migration is additive and its preflight/postflight assert reviewed structures", async () => {
  const migration = await readFile(new URL("../prisma/migrations/20261203100000_customer_deletion_email_otp/migration.sql", import.meta.url), "utf8");
  const preflight = await readFile(new URL("../prisma/migrations/20261203100000_customer_deletion_email_otp/preflight.sql", import.meta.url), "utf8");
  const postflight = await readFile(new URL("../prisma/migrations/20261203100000_customer_deletion_email_otp/postflight.sql", import.meta.url), "utf8");
  assert.match(migration, /^BEGIN;/);
  assert.match(migration, /COMMIT;\s*$/);
  assert.doesNotMatch(migration, /^\s*(DROP|DELETE|TRUNCATE|UPDATE)\b/im);
  assert.match(migration, /REFERENCES "user"\("id"\) ON DELETE CASCADE ON UPDATE CASCADE/);
  assert.match(migration, /REFERENCES "session"\("id"\) ON DELETE CASCADE ON UPDATE CASCADE/);
  assert.match(preflight, /82031c0e2c9faa66dadf02132c1254cb2e19a61789c51064aacbdfb3083b55bd/);
  assert.match(preflight, /OTP enum or table already exists/);
  assert.match(postflight, /expected_columns text\[\]/);
  assert.match(postflight, /contype NOT IN \('p','f','c','n'\)/);
  assert.match(postflight, /customer_account_deletion_otp_challenges_one_active_per_user_key/);
  assert.match(postflight, /confdeltype='c' AND c\.confupdtype='c'/);
});
