import { NextResponse } from "next/server";
import { hashGuestOrderToken, isGuestCheckoutSessionTokenFormatValid, isGuestOrderViewUsable } from "@/lib/guest-order-access";
import { prisma } from "@/lib/prisma";
import { toCustomerOrderView } from "@/lib/customer-order-view";
import { enforceGuestOrderRateLimit } from "@/lib/guest-order-rate-limit";

const COOKIE_NAME = "lc_guest_order_view";
type Context = { params: Promise<{ orderNumber: string }> };
function cookieValue(request: Request, name: string) {
  const part = request.headers.get("cookie")?.split(";").map((entry) => entry.trim()).find((entry) => entry.startsWith(`${name}=`));
  if (!part) return null;
  try { return decodeURIComponent(part.slice(name.length + 1)); } catch { return null; }
}

export async function GET(request: Request, { params }: Context) {
  const { orderNumber } = await params;
  if (!/^LC-[A-Z0-9]{12}$/.test(orderNumber)) return NextResponse.json({ error: "Guest order access could not be verified." }, { status: 404, headers: { "Cache-Control": "private, no-store" } });
  const rate = await enforceGuestOrderRateLimit(request, "order-view", orderNumber);
  if (rate.unavailable) return NextResponse.json({ error: "Guest order security checks are temporarily unavailable." }, { status: 503, headers: { "Cache-Control": "private, no-store" } });
  if (!rate.allowed) return NextResponse.json({ error: "Too many requests. Wait before trying again." }, { status: 429, headers: { "Cache-Control": "private, no-store", "Retry-After": String(rate.retryAfterSeconds) } });
  const token = cookieValue(request, COOKIE_NAME);
  if (!token || !isGuestCheckoutSessionTokenFormatValid(token)) return NextResponse.json({ error: "Guest order access could not be verified." }, { status: 404, headers: { "Cache-Control": "private, no-store" } });
  const access = await prisma.guestOrderAccess.findFirst({
    where: { viewTokenHash: hashGuestOrderToken(token), viewExpiresAt: { gt: new Date() }, viewRevokedAt: null, order: { orderNumber, userId: null } },
    select: { viewExpiresAt: true, viewRevokedAt: true, order: { select: {
      id: true, orderNumber: true, createdAt: true, status: true, paymentStatus: true, currency: true, itemsSubtotal: true, shippingAmount: true, taxAmount: true, total: true, contactName: true, contactEmail: true, contactPhone: true, shippingName: true, shippingPhone: true, shippingCountry: true, shippingState: true, shippingCity: true, shippingPostalCode: true, shippingAddressLine1: true, shippingAddressLine2: true,
      items: { orderBy: { createdAt: "asc" }, select: { id: true, productId: true, productSlug: true, productTitle: true, productImageUrl: true, sku: true, variantName: true, selectedOptions: true, quantity: true, unitPrice: true, lineTotal: true } },
    } } },
  });
  if (!access || !access.order || !isGuestOrderViewUsable({ expiresAt: access.viewExpiresAt, revokedAt: access.viewRevokedAt })) return NextResponse.json({ error: "Guest order access could not be verified." }, { status: 404, headers: { "Cache-Control": "private, no-store" } });
  return NextResponse.json({ order: toCustomerOrderView(access.order) }, { headers: { "Cache-Control": "private, no-store" } });
}
