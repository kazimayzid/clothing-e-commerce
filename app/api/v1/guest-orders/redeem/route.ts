import { randomBytes, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { hashGuestOrderToken, isGuestOrderProofFormatValid, isGuestOrderProofUsable, GUEST_ORDER_VIEW_TTL_MS } from "@/lib/guest-order-access";
import { enforceGuestOrderRateLimit } from "@/lib/guest-order-rate-limit";

const COOKIE_NAME = "lc_guest_order_view";
const equalHash = (left: string, right: string) => {
  const a = Buffer.from(left, "hex"); const b = Buffer.from(right, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
};

export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  if (typeof body !== "object" || body === null || !("orderNumber" in body) || !("proof" in body) || typeof body.orderNumber !== "string" || !/^LC-[A-Z0-9]{12}$/.test(body.orderNumber) || typeof body.proof !== "string" || !isGuestOrderProofFormatValid(body.proof)) {
    return NextResponse.json({ error: "Order number and access proof are required." }, { status: 400, headers: { "Cache-Control": "private, no-store" } });
  }
  const rate = await enforceGuestOrderRateLimit(request, "proof-redemption", body.orderNumber);
  if (rate.unavailable) return NextResponse.json({ error: "Guest order security checks are temporarily unavailable." }, { status: 503, headers: { "Cache-Control": "private, no-store" } });
  if (!rate.allowed) return NextResponse.json({ error: "Too many access attempts. Wait before trying again." }, { status: 429, headers: { "Cache-Control": "private, no-store", "Retry-After": String(rate.retryAfterSeconds) } });
  const access = await prisma.guestOrderAccess.findFirst({ where: { order: { orderNumber: body.orderNumber, userId: null } }, select: { id: true, tokenHash: true, expiresAt: true, consumedAt: true, revokedAt: true } });
  const now = new Date();
  const suppliedHash = hashGuestOrderToken(body.proof);
  if (!access || !isGuestOrderProofUsable(access, now) || !equalHash(access.tokenHash, suppliedHash)) return NextResponse.json({ error: "Order access could not be verified. Check the proof or request a new one." }, { status: 403, headers: { "Cache-Control": "private, no-store" } });
  const viewToken = randomBytes(48).toString("base64url");
  const viewHash = hashGuestOrderToken(viewToken);
  const viewExpiresAt = new Date(now.getTime() + GUEST_ORDER_VIEW_TTL_MS);
  try {
    await prisma.$transaction(async (tx) => {
      const consumed = await tx.guestOrderAccess.updateMany({ where: { id: access.id, tokenHash: access.tokenHash, expiresAt: { gt: now }, consumedAt: null, revokedAt: null }, data: { consumedAt: now, viewTokenHash: viewHash, viewExpiresAt, viewRevokedAt: null } });
      if (consumed.count !== 1) throw new Error("GUEST_PROOF_ALREADY_REDEEMED");
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Error && error.message === "GUEST_PROOF_ALREADY_REDEEMED") return NextResponse.json({ error: "Order access could not be verified. Check the proof or request a new one." }, { status: 403, headers: { "Cache-Control": "private, no-store" } });
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return NextResponse.json({ error: "Order access could not be verified. Check the proof or request a new one." }, { status: 403, headers: { "Cache-Control": "private, no-store" } });
    throw error;
  }
  const response = NextResponse.json({ redeemed: true, expiresAt: viewExpiresAt.toISOString() }, { headers: { "Cache-Control": "private, no-store" } });
  response.cookies.set(COOKIE_NAME, viewToken, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/api/v1/guest-orders", expires: viewExpiresAt });
  return response;
}
