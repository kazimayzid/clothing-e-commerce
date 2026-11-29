import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createGuestOrderAccessEmail } from "@/lib/email-templates";
import { getInvitationBaseUrl, sendTransactionalEmail } from "@/lib/email";
import { canRecoverGuestOrderAccess, createGuestOrderToken, GUEST_ORDER_PROOF_TTL_MS, hashGuestOrderToken, isGuestCheckoutSessionTokenFormatValid } from "@/lib/guest-order-access";
import { enforceGuestOrderRateLimit } from "@/lib/guest-order-rate-limit";

const CHECKOUT_COOKIE = "lc_guest_checkout";
const genericResponse = () => NextResponse.json(
  { message: "If this guest order can be verified, a new access proof will be sent to the order email." },
  { status: 202, headers: { "Cache-Control": "private, no-store" } },
);

function cookieValue(request: Request, name: string) {
  const part = request.headers.get("cookie")?.split(";").map((entry) => entry.trim()).find((entry) => entry.startsWith(`${name}=`));
  if (!part) return null;
  try { return decodeURIComponent(part.slice(name.length + 1)); } catch { return null; }
}

export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  const orderNumber = typeof body === "object" && body !== null && "orderNumber" in body && typeof body.orderNumber === "string" ? body.orderNumber : "";
  if (!/^LC-[A-Z0-9]{12}$/.test(orderNumber)) return NextResponse.json({ error: "Enter a valid guest order number." }, { status: 400, headers: { "Cache-Control": "private, no-store" } });

  const rate = await enforceGuestOrderRateLimit(request, "proof-recovery", orderNumber);
  if (rate.unavailable) return NextResponse.json({ error: "Guest order security checks are temporarily unavailable." }, { status: 503, headers: { "Cache-Control": "private, no-store" } });
  if (!rate.allowed) return NextResponse.json({ error: "Too many requests. Wait before trying again." }, { status: 429, headers: { "Cache-Control": "private, no-store", "Retry-After": String(rate.retryAfterSeconds) } });

  const guestToken = cookieValue(request, CHECKOUT_COOKIE);
  if (!guestToken || !isGuestCheckoutSessionTokenFormatValid(guestToken)) return genericResponse();
  const now = new Date();
  const sessionHash = hashGuestOrderToken(guestToken);
  const session = await prisma.guestCheckoutSession.findFirst({
    where: { tokenHash: sessionHash, expiresAt: { gt: now }, revokedAt: null },
    select: { id: true },
  });
  if (!session) return genericResponse();

  const order = await prisma.order.findFirst({
    where: { orderNumber, userId: null, guestSessionId: session.id },
    select: { id: true, contactEmail: true, userId: true, guestSessionId: true },
  });
  if (!order || !canRecoverGuestOrderAccess({ orderUserId: order.userId, orderGuestSessionId: order.guestSessionId, sessionId: session.id })) return genericResponse();

  const access = createGuestOrderToken();
  const expiresAt = new Date(now.getTime() + GUEST_ORDER_PROOF_TTL_MS);
  const verifiedOrder = await prisma.$transaction(async (tx) => {
    const currentSession = await tx.guestCheckoutSession.findFirst({
      where: { id: session.id, tokenHash: sessionHash, expiresAt: { gt: now }, revokedAt: null },
      select: { id: true },
    });
    if (!currentSession) return null;
    const currentOrder = await tx.order.findFirst({
      where: { id: order.id, orderNumber, userId: null, guestSessionId: currentSession.id },
      select: { id: true, contactEmail: true, userId: true, guestSessionId: true },
    });
    if (!currentOrder || !canRecoverGuestOrderAccess({ orderUserId: currentOrder.userId, orderGuestSessionId: currentOrder.guestSessionId, sessionId: currentSession.id })) return null;
    await tx.guestOrderAccess.upsert({
      where: { orderId: currentOrder.id },
      create: { orderId: currentOrder.id, tokenHash: access.hash, expiresAt },
      update: {
        tokenHash: access.hash,
        expiresAt,
        consumedAt: null,
        revokedAt: null,
        viewTokenHash: null,
        viewExpiresAt: null,
        viewRevokedAt: now,
      },
    });
    return currentOrder;
  }, { isolationLevel: "Serializable", maxWait: 5000, timeout: 10000 });

  if (verifiedOrder) {
    try {
      const origin = getInvitationBaseUrl();
      await sendTransactionalEmail(createGuestOrderAccessEmail({
        to: verifiedOrder.contactEmail,
        orderNumber,
        accessProof: access.token,
        trackingUrl: `${origin}/guest-orders/${encodeURIComponent(orderNumber)}`,
      }));
    } catch {
      console.error("Guest order proof recovery email delivery failed.");
    }
  }
  return genericResponse();
}
