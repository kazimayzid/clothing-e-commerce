import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { hashGuestOrderToken } from "@/lib/guest-order-access";
import { enforceGuestOrderRateLimit } from "@/lib/guest-order-rate-limit";

const COOKIE_NAME = "lc_guest_checkout";
const TTL_MS = 90 * 24 * 60 * 60 * 1000;

function getCookie(request: Request, name: string) {
  const entry = request.headers.get("cookie")?.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name}=`));
  if (!entry) return null;
  try { return decodeURIComponent(entry.slice(name.length + 1)); } catch { return null; }
}

export async function POST(request: Request) {
  const session = await auth.api.getSession({ headers: request.headers });
  if (session) return NextResponse.json({ error: "A signed-in account does not need a guest checkout session." }, { status: 409, headers: { "Cache-Control": "private, no-store" } });
  const rate = await enforceGuestOrderRateLimit(request, "guest-session");
  if (rate.unavailable) return NextResponse.json({ error: "Guest checkout security checks are temporarily unavailable." }, { status: 503, headers: { "Cache-Control": "private, no-store" } });
  if (!rate.allowed) return NextResponse.json({ error: "Too many guest checkout sessions. Wait before trying again." }, { status: 429, headers: { "Cache-Control": "private, no-store", "Retry-After": String(rate.retryAfterSeconds) } });
  const currentToken = getCookie(request, COOKIE_NAME);
  const now = new Date();
  if (currentToken) {
    const current = await prisma.guestCheckoutSession.findFirst({ where: { tokenHash: hashGuestOrderToken(currentToken), expiresAt: { gt: now }, revokedAt: null }, select: { id: true, expiresAt: true } });
    if (current) return NextResponse.json({ session: { expiresAt: current.expiresAt.toISOString() } }, { headers: { "Cache-Control": "private, no-store" } });
  }
  const token = randomBytes(48).toString("base64url");
  const expiresAt = new Date(now.getTime() + TTL_MS);
  const oldHash = currentToken ? hashGuestOrderToken(currentToken) : null;
  await prisma.$transaction(async (tx) => {
    if (oldHash) await tx.guestCheckoutSession.updateMany({ where: { tokenHash: oldHash, revokedAt: null }, data: { revokedAt: now } });
    await tx.guestCheckoutSession.create({ data: { tokenHash: hashGuestOrderToken(token), expiresAt } });
  });
  const response = NextResponse.json({ session: { expiresAt: expiresAt.toISOString() } }, { headers: { "Cache-Control": "private, no-store" } });
  response.cookies.set(COOKIE_NAME, token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/api/v1", expires: expiresAt });
  return response;
}
