import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma/client";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { requireCustomerCartAccess } from "@/lib/cart-api";
import { createCustomerDeletionOtpEmail } from "@/lib/email-templates";
import { getEmailConfigurationError, isEmailConfigured, sendTransactionalEmail } from "@/lib/email";
import { enforceGuestOrderRateLimit } from "@/lib/guest-order-rate-limit";
import {
  CUSTOMER_DELETION_OTP_RESEND_COOLDOWN_SECONDS,
  CUSTOMER_DELETION_OTP_TTL_MS,
  generateCustomerDeletionOtp,
  getDeletionOtpSecret,
  getOtpCooldownSeconds,
  hashCustomerDeletionOtp,
  hashCustomerDeletionOtpEmail,
  maskVerifiedEmail,
  sendDeletionOtpWithInvalidation,
  selectDeletionReauthenticationMethod,
} from "@/lib/customer-deletion-otp";

export const runtime = "nodejs";
const noStore = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };

function isSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  return Boolean(origin && origin === new URL(request.url).origin);
}

function tooManyRequests(retryAfterSeconds: number) {
  return NextResponse.json(
    { error: "Please wait before requesting another verification code.", code: "OTP_RATE_LIMITED", retryAfterSeconds },
    { status: 429, headers: { ...noStore, "Retry-After": String(retryAfterSeconds) } },
  );
}

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "This account request must come from this website." }, { status: 403, headers: noStore });
  const access = await requireCustomerCartAccess(request);
  if (!access.ok) return access.response;
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session || session.user.id !== access.userId) return NextResponse.json({ error: "Sign in again before continuing." }, { status: 401, headers: noStore });

  const [user, accounts] = await Promise.all([
    prisma.user.findUnique({ where: { id: access.userId }, select: { name: true, email: true, emailVerified: true, isActive: true } }),
    prisma.account.findMany({ where: { userId: access.userId }, select: { providerId: true, password: true } }),
  ]);
  if (!user?.isActive || !user.emailVerified) return NextResponse.json({ error: "A verified email address is required for this verification method.", code: "VERIFIED_EMAIL_REQUIRED" }, { status: 403, headers: noStore });
  const providerIds = accounts.filter(({ providerId, password }) => providerId !== "credential" || Boolean(password)).map(({ providerId }) => providerId);
  const method = selectDeletionReauthenticationMethod({ emailVerified: user.emailVerified, providerIds });
  if (method === "PASSWORD") return NextResponse.json({ error: "Use your current password to verify this account.", code: "PASSWORD_REAUTH_REQUIRED" }, { status: 409, headers: noStore });
  if (method !== "EMAIL_OTP") return NextResponse.json({ error: "A verified Google-only customer account is required for email verification.", code: "GOOGLE_ONLY_ACCOUNT_REQUIRED" }, { status: 403, headers: noStore });

  const secret = getDeletionOtpSecret();
  if (!secret) return NextResponse.json({ error: "Email verification is not configured. Contact support or try again later.", code: "OTP_CONFIGURATION_UNAVAILABLE" }, { status: 503, headers: noStore });
  if (!isEmailConfigured()) return NextResponse.json({ error: getEmailConfigurationError() ?? "Email delivery is unavailable. Try again later.", code: "EMAIL_DELIVERY_UNAVAILABLE" }, { status: 503, headers: noStore });

  const rate = await enforceGuestOrderRateLimit(request, "deletion-otp-request", undefined, access.userId);
  if (rate.unavailable) return NextResponse.json({ error: "Verification service is temporarily unavailable. Try again later.", code: "OTP_RATE_LIMIT_UNAVAILABLE" }, { status: 503, headers: noStore });
  if (!rate.allowed) return tooManyRequests(rate.retryAfterSeconds);

  const now = new Date();
  const challengeId = randomUUID();
  const otp = generateCustomerDeletionOtp();
  let challenge: { createdAt: Date; expiresAt: Date };
  try {
    const created = await prisma.$transaction(async (tx) => {
      await tx.customerAccountDeletionOtpChallenge.deleteMany({ where: { expiresAt: { lt: new Date(now.getTime() - 24 * 60 * 60_000) } } });
      const latest = await tx.customerAccountDeletionOtpChallenge.findFirst({
        where: { userId: access.userId },
        orderBy: { createdAt: "desc" },
        select: { createdAt: true },
      });
      const cooldown = latest ? getOtpCooldownSeconds(latest.createdAt, now) : 0;
      if (cooldown > 0) return { cooldown } as const;

      await tx.customerAccountDeletionOtpChallenge.updateMany({
        where: { userId: access.userId, status: "PENDING_DELIVERY", createdAt: { lt: new Date(now.getTime() - CUSTOMER_DELETION_OTP_RESEND_COOLDOWN_SECONDS * 1000) } },
        data: { status: "INVALIDATED", invalidatedAt: now },
      });
      const expiresAt = new Date(now.getTime() + CUSTOMER_DELETION_OTP_TTL_MS);
      const createdChallenge = await tx.customerAccountDeletionOtpChallenge.create({
        data: {
          id: challengeId,
          userId: access.userId,
          sessionId: session.session.id,
          emailHash: hashCustomerDeletionOtpEmail(user.email, secret),
          codeHash: hashCustomerDeletionOtp(challengeId, otp, secret),
          status: "PENDING_DELIVERY",
          expiresAt,
        },
        select: { createdAt: true, expiresAt: true },
      });
      return { challenge: createdChallenge } as const;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if ("cooldown" in created && typeof created.cooldown === "number") return tooManyRequests(created.cooldown);
    challenge = created.challenge;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2002" || error.code === "P2034")) return tooManyRequests(CUSTOMER_DELETION_OTP_RESEND_COOLDOWN_SECONDS);
    console.error("Customer deletion OTP challenge could not be created.");
    return NextResponse.json({ error: "Could not start email verification. Try again later.", code: "OTP_REQUEST_FAILED" }, { status: 503, headers: noStore });
  }

  const delivered = await sendDeletionOtpWithInvalidation({
    send: () => sendTransactionalEmail(createCustomerDeletionOtpEmail({ to: user.email, otp })),
    invalidate: () => prisma.customerAccountDeletionOtpChallenge.updateMany({
      where: { id: challengeId, status: "PENDING_DELIVERY" },
      data: { status: "INVALIDATED", invalidatedAt: new Date() },
    }),
  });
  if (!delivered) {
    return NextResponse.json({ error: "We could not send the verification email. Wait briefly, then retry.", code: "OTP_EMAIL_FAILED", retryAfterSeconds: CUSTOMER_DELETION_OTP_RESEND_COOLDOWN_SECONDS }, { status: 503, headers: { ...noStore, "Retry-After": String(CUSTOMER_DELETION_OTP_RESEND_COOLDOWN_SECONDS) } });
  }

  try {
    const activated = await prisma.$transaction(async (tx) => {
      const activationTime = new Date();
      if (challenge.expiresAt <= activationTime) return false;
      await tx.customerAccountDeletionOtpChallenge.updateMany({ where: { userId: access.userId, status: "ACTIVE" }, data: { status: "INVALIDATED", invalidatedAt: activationTime } });
      const result = await tx.customerAccountDeletionOtpChallenge.updateMany({
        where: { id: challengeId, userId: access.userId, sessionId: session.session.id, status: "PENDING_DELIVERY", expiresAt: { gt: activationTime } },
        data: { status: "ACTIVE" },
      });
      return result.count === 1;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (!activated) {
      await prisma.customerAccountDeletionOtpChallenge.updateMany({ where: { id: challengeId, status: "PENDING_DELIVERY" }, data: { status: "INVALIDATED", invalidatedAt: new Date() } });
      return NextResponse.json({ error: "The verification request expired before delivery completed. Request a new code.", code: "OTP_EXPIRED" }, { status: 409, headers: noStore });
    }
  } catch {
    await prisma.customerAccountDeletionOtpChallenge.updateMany({ where: { id: challengeId, status: "PENDING_DELIVERY" }, data: { status: "INVALIDATED", invalidatedAt: new Date() } }).catch(() => undefined);
    return NextResponse.json({ error: "We could not confirm email delivery. Request a new code shortly.", code: "OTP_EMAIL_FAILED", retryAfterSeconds: CUSTOMER_DELETION_OTP_RESEND_COOLDOWN_SECONDS }, { status: 503, headers: noStore });
  }

  return NextResponse.json({
    sent: true,
    maskedEmail: maskVerifiedEmail(user.email),
    expiresInSeconds: Math.max(0, Math.floor((challenge.expiresAt.getTime() - Date.now()) / 1000)),
    retryAfterSeconds: CUSTOMER_DELETION_OTP_RESEND_COOLDOWN_SECONDS,
  }, { headers: noStore });
}
