import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { CartServiceError } from "@/lib/customer-cart";
import { createCustomerOrder } from "@/lib/customer-checkout";
import { checkoutRequestSchema } from "@/lib/checkout-validation";
import { requireCustomerCartAccess } from "@/lib/cart-api";
import { createGuestOrderAccessEmail } from "@/lib/email-templates";
import { getInvitationBaseUrl, sendTransactionalEmail } from "@/lib/email";
import { enforceGuestOrderRateLimit } from "@/lib/guest-order-rate-limit";

const COOKIE_NAME = "lc_guest_checkout";
function cookieValue(request: Request, name: string) {
  const entry = request.headers.get("cookie")?.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name}=`));
  if (!entry) return null;
  try { return decodeURIComponent(entry.slice(name.length + 1)); } catch { return null; }
}

export async function POST(request: Request) {
  try {
    const parsed = checkoutRequestSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Checkout details are incomplete or invalid.", code: "INVALID_CHECKOUT" }, { status: 400, headers: { "Cache-Control": "private, no-store" } });
    const session = await auth.api.getSession({ headers: request.headers });
    let userId: string | null = null;
    if (session) {
      const access = await requireCustomerCartAccess(request);
      if (!access.ok) return access.response;
      userId = access.userId;
    } else if (!parsed.data.items?.length) {
      return NextResponse.json({ error: "Guest checkout requires the items currently in your cart.", code: "GUEST_CART_REQUIRED" }, { status: 400, headers: { "Cache-Control": "private, no-store" } });
    }
    if (!userId) {
      const rate = await enforceGuestOrderRateLimit(request, "checkout");
      if (rate.unavailable) return NextResponse.json({ error: "Guest checkout security checks are temporarily unavailable.", code: "GUEST_SECURITY_UNAVAILABLE" }, { status: 503, headers: { "Cache-Control": "private, no-store" } });
      if (!rate.allowed) return NextResponse.json({ error: "Too many checkout attempts. Wait before trying again.", code: "GUEST_CHECKOUT_RATE_LIMITED" }, { status: 429, headers: { "Cache-Control": "private, no-store", "Retry-After": String(rate.retryAfterSeconds) } });
    }
    const guestToken = userId ? null : cookieValue(request, COOKIE_NAME);
    const order = await createCustomerOrder(parsed.data, userId, guestToken);
    if (order.guestAccessProof) {
      try {
        const origin = getInvitationBaseUrl();
        await sendTransactionalEmail(createGuestOrderAccessEmail({ to: parsed.data.contactEmail, orderNumber: order.orderNumber, accessProof: order.guestAccessProof, trackingUrl: `${origin}/guest-orders/${encodeURIComponent(order.orderNumber)}` }));
      } catch {
        console.error("Guest order access email delivery failed; customer can request a replacement proof.");
      }
    }
    return NextResponse.json({ order: { id: order.id, orderNumber: order.orderNumber, replayed: order.replayed } }, { status: order.replayed ? 200 : 201, headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof CartServiceError) return NextResponse.json({ error: error.message, code: error.code }, { status: error.status, headers: { "Cache-Control": "private, no-store" } });
    console.error("Checkout could not be completed", error);
    return NextResponse.json({ error: "Could not complete checkout. Please retry with the same checkout key.", code: "CHECKOUT_FAILED" }, { status: 500, headers: { "Cache-Control": "private, no-store" } });
  }
}
