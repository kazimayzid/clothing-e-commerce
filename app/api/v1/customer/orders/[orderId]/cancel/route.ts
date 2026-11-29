import { CartServiceError } from "@/lib/customer-cart";
import { cartJson, requireCustomerCartAccess, withCartApiErrors } from "@/lib/cart-api";
import { prisma } from "@/lib/prisma";

type Context = { params: Promise<{ orderId: string }> };

export const POST = withCartApiErrors(async (request: Request, { params }: Context) => {
  const access = await requireCustomerCartAccess(request);
  if (!access.ok) return access.response;
  const { orderId } = await params;
  const result = await prisma.$transaction(async (tx) => {
    const order = await tx.order.findFirst({ where: { id: orderId, userId: access.userId }, select: { id: true, status: true, stockReservationStatus: true, items: { select: { variantId: true, quantity: true } } } });
    if (!order) throw new CartServiceError(404, "ORDER_NOT_FOUND", "Order not found.");
    if (order.status !== "PENDING" || order.stockReservationStatus !== "RESERVED") throw new CartServiceError(409, "ORDER_CANNOT_BE_CANCELLED", "This order can no longer be cancelled online.");
    const updated = await tx.order.updateMany({ where: { id: order.id, userId: access.userId, status: "PENDING", stockReservationStatus: "RESERVED" }, data: { status: "CANCELLED", stockReservationStatus: "RELEASED", stockReleasedAt: new Date(), stockReservationExpiresAt: null } });
    if (updated.count !== 1) throw new CartServiceError(409, "ORDER_CHANGED", "The order status changed. Refresh and try again.");
    for (const item of order.items) {
      if (!item.variantId) continue;
      await tx.productVariant.updateMany({ where: { id: item.variantId }, data: { stockQuantity: { increment: item.quantity } } });
    }
    return { id: order.id, status: "CANCELLED" as const, stockReservationStatus: "RELEASED" as const };
  }, { isolationLevel: "Serializable", maxWait: 5000, timeout: 10000 });
  return cartJson({ order: result });
});
