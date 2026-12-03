import { createHmac, randomInt, timingSafeEqual } from "node:crypto";

export const CUSTOMER_DELETION_OTP_TTL_MS = 5 * 60_000;
export const CUSTOMER_DELETION_OTP_RESEND_COOLDOWN_SECONDS = 60;
export const CUSTOMER_DELETION_OTP_MAX_ATTEMPTS = 5;

export type DeletionReauthenticationMethod = "PASSWORD" | "EMAIL_OTP" | "UNAVAILABLE";

export function isDeletionOtpChallengeUsable(input: {
  status: string;
  challengeUserId: string;
  challengeSessionId: string;
  challengeEmailHash: string;
  attempts: number;
  expiresAt: Date;
  userId: string;
  sessionId: string;
  emailHash: string;
  now?: Date;
}) {
  const now = input.now ?? new Date();
  return input.status === "ACTIVE"
    && input.challengeUserId === input.userId
    && input.challengeSessionId === input.sessionId
    && input.challengeEmailHash === input.emailHash
    && Number.isInteger(input.attempts)
    && input.attempts >= 0
    && input.attempts < CUSTOMER_DELETION_OTP_MAX_ATTEMPTS
    && input.expiresAt.getTime() > now.getTime();
}

export async function consumeDeletionOtpChallengeOnce(consume: () => Promise<{ count: number }>) {
  const result = await consume();
  return result.count === 1;
}

export async function sendDeletionOtpWithInvalidation(input: {
  send: () => Promise<unknown>;
  invalidate: () => Promise<unknown>;
}) {
  try {
    await input.send();
    return true;
  } catch {
    await input.invalidate().catch(() => undefined);
    return false;
  }
}

export function selectDeletionReauthenticationMethod(input: {
  emailVerified: boolean;
  providerIds: readonly string[];
}): DeletionReauthenticationMethod {
  if (!input.emailVerified) return "UNAVAILABLE";
  if (input.providerIds.includes("credential")) return "PASSWORD";
  if (input.providerIds.includes("google")) return "EMAIL_OTP";
  return "UNAVAILABLE";
}

export function getDeletionOtpSecret(value = process.env.CUSTOMER_DELETION_OTP_HMAC_SECRET) {
  if (!value || Buffer.byteLength(value, "utf8") < 32) return null;
  return value;
}

export function generateCustomerDeletionOtp() {
  return randomInt(0, 1_000_000).toString().padStart(6, "0");
}

function hmac(value: string, secret: string) {
  return createHmac("sha256", secret).update(value, "utf8").digest("hex");
}

export function hashCustomerDeletionOtp(challengeId: string, otp: string, secret: string) {
  if (!/^\d{6}$/.test(otp)) throw new Error("OTP_FORMAT_INVALID");
  return hmac(`lunecraft:account-deletion-otp:v1:${challengeId}:${otp}`, secret);
}

export function hashCustomerDeletionOtpEmail(email: string, secret: string) {
  return hmac(`lunecraft:account-deletion-otp-email:v1:${email.trim().toLowerCase()}`, secret);
}

export function verifyCustomerDeletionOtp(input: {
  challengeId: string;
  submittedOtp: string;
  storedHash: string;
  secret: string;
}) {
  if (!/^\d{6}$/.test(input.submittedOtp) || !/^[a-f0-9]{64}$/i.test(input.storedHash)) return false;
  const expected = Buffer.from(hashCustomerDeletionOtp(input.challengeId, input.submittedOtp, input.secret), "hex");
  const stored = Buffer.from(input.storedHash, "hex");
  return expected.length === stored.length && timingSafeEqual(expected, stored);
}

export function maskVerifiedEmail(email: string) {
  const [local, domain] = email.trim().split("@");
  if (!local || !domain) return "your verified email address";
  const domainParts = domain.split(".");
  const maskedDomain = domainParts.map((part, index) => index === domainParts.length - 1 ? part : `${part.slice(0, 1)}***`).join(".");
  return `${local.slice(0, 1)}***@${maskedDomain}`;
}

export function getOtpCooldownSeconds(createdAt: Date, now: Date, cooldownSeconds = CUSTOMER_DELETION_OTP_RESEND_COOLDOWN_SECONDS) {
  return Math.max(0, Math.ceil((createdAt.getTime() + cooldownSeconds * 1000 - now.getTime()) / 1000));
}
