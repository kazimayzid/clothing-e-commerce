import { NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma/client";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { requireCustomerCartAccess } from "@/lib/cart-api";
import { enforceGuestOrderRateLimit } from "@/lib/guest-order-rate-limit";
import {
  CUSTOMER_DELETION_OTP_MAX_ATTEMPTS,
  consumeDeletionOtpChallengeOnce,
  getDeletionOtpSecret,
  hashCustomerDeletionOtpEmail,
  isDeletionOtpChallengeUsable,
  selectDeletionReauthenticationMethod,
  verifyCustomerDeletionOtp,
} from "@/lib/customer-deletion-otp";
import {
  CUSTOMER_DELETION_PROOF_TTL_MS,
  hashOpaqueValue,
  randomOpaqueValue,
  serializeDeletionProofCookie,
} from "@/lib/customer-deletion-reauth";
import { canDeleteCustomerAccount } from "@/lib/customer-deletion-policy";

export const runtime = "nodejs";
const noStore = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
const bodySchema = z.object({ code: z.string().regex(/^\d{6}$/) }).strict();
const genericInvalid = { error: "The verification code is invalid or expired. Check it and try again.", code: "OTP_INVALID_OR_EXPIRED" };

function isSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  return Boolean(origin && origin === new URL(request.url).origin);
}

async function invalidateChallenge(challengeId: string, now = new Date()) {
  await prisma.customerAccountDeletionOtpChallenge.updateMany({
    where: { id: challengeId, status: "ACTIVE" },
    data: { status: "INVALIDATED", invalidatedAt: now },
  });
}

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "This account request must come from this website." }, { status: 403, headers: noStore });
  const access = await requireCustomerCartAccess(request);
  if (!access.ok) return access.response;
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session || session.user.id !== access.userId) return NextResponse.json({ error: "Sign in again before continuing." }, { status: 401, headers: noStore });

  const rate = await enforceGuestOrderRateLimit(request, "deletion-otp-verify", undefined, access.userId);
  if (rate.unavailable) return NextResponse.json({ error: "Verification service is temporarily unavailable. Try again later.", code: "OTP_RATE_LIMIT_UNAVAILABLE" }, { status: 503, headers: noStore });
  if (!rate.allowed) return NextResponse.json({ error: "Too many verification attempts. Request another code later.", code: "OTP_RATE_LIMITED", retryAfterSeconds: rate.retryAfterSeconds }, { status: 429, headers: { ...noStore, "Retry-After": String(rate.retryAfterSeconds) } });

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Enter the six-digit code from your email.", code: "OTP_FORMAT_INVALID" }, { status: 400, headers: noStore });
  const secret = getDeletionOtpSecret();
  if (!secret) return NextResponse.json({ error: "Email verification is not configured. Contact support or try again later.", code: "OTP_CONFIGURATION_UNAVAILABLE" }, { status: 503, headers: noStore });

  const [user, accounts, challenge] = await Promise.all([
    prisma.user.findUnique({
      where: { id: access.userId },
      select: {
        email: true,
        emailVerified: true,
        isActive: true,
        isProtectedSuperAdmin: true,
        customerProfile: { select: { status: true } },
        roles: { select: { role: { select: { scope: true } } } },
      },
    }),
    prisma.account.findMany({ where: { userId: access.userId }, select: { providerId: true, password: true } }),
    prisma.customerAccountDeletionOtpChallenge.findFirst({
      where: { userId: access.userId, sessionId: session.session.id, status: "ACTIVE" },
      orderBy: { createdAt: "desc" },
    }),
  ]);
  const providerIds = accounts.filter(({ providerId, password }) => providerId !== "credential" || Boolean(password)).map(({ providerId }) => providerId);
  const method = selectDeletionReauthenticationMethod({ emailVerified: Boolean(user?.emailVerified), providerIds });
  const now = new Date();
  if (!user || !user.emailVerified || method !== "EMAIL_OTP" || !challenge) return NextResponse.json(genericInvalid, { status: 400, headers: noStore });

  const emailHash = hashCustomerDeletionOtpEmail(user.email, secret);
  if (challenge.emailHash !== emailHash) {
    await invalidateChallenge(challenge.id, now);
    return NextResponse.json(genericInvalid, { status: 400, headers: noStore });
  }
  if (!isDeletionOtpChallengeUsable({
    status: challenge.status,
    challengeUserId: challenge.userId,
    challengeSessionId: challenge.sessionId,
    challengeEmailHash: challenge.emailHash,
    attempts: challenge.attempts,
    expiresAt: challenge.expiresAt,
    userId: access.userId,
    sessionId: session.session.id,
    emailHash,
    now,
  })) {
    await invalidateChallenge(challenge.id, now);
    return NextResponse.json(genericInvalid, { status: 400, headers: noStore });
  }

  const codeMatches = verifyCustomerDeletionOtp({ challengeId: challenge.id, submittedOtp: parsed.data.code, storedHash: challenge.codeHash, secret });
  if (!codeMatches) {
    const attempted = await prisma.customerAccountDeletionOtpChallenge.updateMany({
      where: { id: challenge.id, userId: access.userId, sessionId: session.session.id, status: "ACTIVE", expiresAt: { gt: now }, attempts: { lt: CUSTOMER_DELETION_OTP_MAX_ATTEMPTS } },
      data: { attempts: { increment: 1 } },
    });
    if (attempted.count !== 1) return NextResponse.json(genericInvalid, { status: 400, headers: noStore });
    const updated = await prisma.customerAccountDeletionOtpChallenge.findUnique({ where: { id: challenge.id }, select: { attempts: true } });
    if (updated && updated.attempts >= CUSTOMER_DELETION_OTP_MAX_ATTEMPTS) await invalidateChallenge(challenge.id, now);
    return NextResponse.json({ error: updated?.attempts && updated.attempts >= CUSTOMER_DELETION_OTP_MAX_ATTEMPTS ? "Too many incorrect codes. Request a new code after the resend cooldown." : genericInvalid.error, code: updated?.attempts && updated.attempts >= CUSTOMER_DELETION_OTP_MAX_ATTEMPTS ? "OTP_ATTEMPTS_EXCEEDED" : genericInvalid.code, attemptsRemaining: Math.max(0, CUSTOMER_DELETION_OTP_MAX_ATTEMPTS - (updated?.attempts ?? 0)) }, { status: 400, headers: noStore });
  }

  const rawProof = randomOpaqueValue();
  const tokenHash = hashOpaqueValue(rawProof);
  try {
    const proofIssued = await prisma.$transaction(async (tx) => {
      const consumed = await consumeDeletionOtpChallengeOnce(() => tx.customerAccountDeletionOtpChallenge.updateMany({
        where: {
          id: challenge.id,
          userId: access.userId,
          sessionId: session.session.id,
          emailHash,
          codeHash: challenge.codeHash,
          status: "ACTIVE",
          attempts: { lt: CUSTOMER_DELETION_OTP_MAX_ATTEMPTS },
          expiresAt: { gt: now },
        },
        data: { status: "CONSUMED", consumedAt: now },
      }));
      if (!consumed) return false;

      const current = await tx.user.findUnique({
        where: { id: access.userId },
        select: {
          email: true,
          emailVerified: true,
          isActive: true,
          isProtectedSuperAdmin: true,
          customerProfile: { select: { status: true } },
          roles: { select: { role: { select: { scope: true } } } },
          accounts: { select: { providerId: true, password: true } },
        },
      });
      const scopes = current?.roles.map(({ role }) => role.scope) ?? [];
      const currentProviderIds = current?.accounts.filter(({ providerId, password }) => providerId !== "credential" || Boolean(password)).map(({ providerId }) => providerId) ?? [];
      const methodNow = selectDeletionReauthenticationMethod({ emailVerified: Boolean(current?.emailVerified), providerIds: currentProviderIds });
      if (!current || !current.emailVerified || hashCustomerDeletionOtpEmail(current.email, secret) !== emailHash || methodNow !== "EMAIL_OTP" || !canDeleteCustomerAccount({
        isActive: Boolean(current.isActive),
        isProtectedSuperAdmin: Boolean(current.isProtectedSuperAdmin),
        scopes,
        customerStatus: current.customerProfile?.status ?? null,
      })) return false;

      await tx.customerAccountDeletionProof.deleteMany({ where: { expiresAt: { lte: now } } });
      await tx.customerAccountDeletionProof.create({ data: { tokenHash, userId: access.userId, sessionId: session.session.id, expiresAt: new Date(now.getTime() + CUSTOMER_DELETION_PROOF_TTL_MS) } });
      return true;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (!proofIssued) return NextResponse.json(genericInvalid, { status: 400, headers: noStore });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return NextResponse.json({ error: "Your account changed during verification. Request a new code and retry.", code: "ACCOUNT_CHANGED" }, { status: 409, headers: noStore });
    console.error("Customer deletion OTP proof issuance failed.");
    return NextResponse.json({ error: "Could not complete verification. Request a new code and retry.", code: "OTP_VERIFICATION_FAILED" }, { status: 503, headers: noStore });
  }

  const response = NextResponse.json({ verified: true, expiresInSeconds: 300 }, { headers: noStore });
  response.headers.append("Set-Cookie", serializeDeletionProofCookie(rawProof));
  return response;
}
