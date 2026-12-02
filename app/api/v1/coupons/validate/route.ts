import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { requireCustomerCartAccess } from "@/lib/cart-api";
import { CartServiceError } from "@/lib/customer-cart";
import { quoteCoupon } from "@/lib/coupon-service";
import { couponQuoteRequestSchema } from "@/lib/coupon-validation";
import { hashGuestOrderToken } from "@/lib/guest-order-access";
import { couponSchemaUnavailableResponse, isCouponSchemaError } from "@/lib/coupon-api-error";

const COOKIE_NAME = "lc_guest_checkout";
const headers = { "Cache-Control": "private, no-store" };

function getCookie(request: Request, name: string) {
  const entry = request.headers.get("cookie")?.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name}=`));
  if (!entry) return null;
  try { return decodeURIComponent(entry.slice(name.length + 1)); } catch { return null; }
}

export async function POST(request: Request) {
  try {
    const parsed = couponQuoteRequestSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Coupon request is invalid.", code: "INVALID_COUPON_REQUEST" }, { status: 400, headers });
    const session = await auth.api.getSession({ headers: request.headers });
    let userId: string | null = null;
    let guestSessionId: string | null = null;
    if (session) {
      const access = await requireCustomerCartAccess(request);
      if (!access.ok) return access.response;
      userId = access.userId;
    } else {
      const token = getCookie(request, COOKIE_NAME);
      if (!token) return NextResponse.json({ error: "Start secure guest checkout before validating a coupon.", code: "GUEST_SESSION_REQUIRED" }, { status: 428, headers });
      const guestSession = await prisma.guestCheckoutSession.findFirst({ where: { tokenHash: hashGuestOrderToken(token), expiresAt: { gt: new Date() }, revokedAt: null }, select: { id: true } });
      if (!guestSession) return NextResponse.json({ error: "Your guest checkout session expired. Start checkout again.", code: "GUEST_SESSION_EXPIRED" }, { status: 409, headers });
      guestSessionId = guestSession.id;
    }
    const result = await quoteCoupon({ code: parsed.data.code, userId, guestSessionId, guestItems: parsed.data.items });
    return NextResponse.json(result, { headers });
  } catch (error) {
    if (error instanceof CartServiceError) return NextResponse.json({ error: error.message, code: error.code }, { status: error.status, headers });
    console.error("Coupon validation failed", error);
    if (isCouponSchemaError(error)) return couponSchemaUnavailableResponse();
    return NextResponse.json({ error: "Could not validate this coupon.", code: "COUPON_VALIDATION_FAILED" }, { status: 500, headers });
  }
}
