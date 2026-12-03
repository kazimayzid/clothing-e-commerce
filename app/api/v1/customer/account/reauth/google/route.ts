import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { requireCustomerCartAccess } from "@/lib/cart-api";
import { selectDeletionReauthenticationMethod } from "@/lib/customer-deletion-otp";

export const runtime = "nodejs";
const noStore = { "Cache-Control": "private, no-store" };

function isSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  return Boolean(origin && origin === new URL(request.url).origin);
}

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "This account request must come from this website." }, { status: 403, headers: noStore });
  const access = await requireCustomerCartAccess(request);
  if (!access.ok) return access.response;
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session || session.user.id !== access.userId) return NextResponse.json({ error: "Sign in again before continuing." }, { status: 401, headers: noStore });

  const [user, accounts] = await Promise.all([
    prisma.user.findUnique({ where: { id: access.userId }, select: { emailVerified: true } }),
    prisma.account.findMany({ where: { userId: access.userId }, select: { providerId: true, password: true } }),
  ]);
  const providerIds = accounts.filter(({ providerId, password }) => providerId !== "credential" || Boolean(password)).map(({ providerId }) => providerId);
  const method = selectDeletionReauthenticationMethod({ emailVerified: Boolean(user?.emailVerified), providerIds });
  if (method === "PASSWORD") return NextResponse.json({ error: "Use your current password to verify this account.", code: "PASSWORD_REAUTH_REQUIRED" }, { status: 409, headers: noStore });
  if (method === "EMAIL_OTP") return NextResponse.json({ error: "Google-only accounts must verify through the verified-email code flow.", code: "EMAIL_OTP_REQUIRED" }, { status: 409, headers: noStore });
  return NextResponse.json({ error: "A verified, supported customer sign-in method is required.", code: "REAUTHENTICATION_UNAVAILABLE" }, { status: 403, headers: noStore });
}
