import "server-only";

import { prisma } from "@/lib/prisma";

export async function releaseExpiredOrderReservations(now = new Date(), limit = 50) {
  const candidates = await prisma.order.findMany({
    where: { status: "PENDING", stockReservationStatus: "RESERVED", stockReservationExpiresAt: { lte: now } },
    orderBy: { stockReservationExpiresAt: "asc" },
    take: Math.min(Math.max(limit, 1), 100),
    select: { id: true, items: { select: { variantId: true, quantity: true } } },
  });
  let released = 0;
  for (const order of candidates) {
    const didRelease = await prisma.$transaction(async (tx) => {
      const changed = await tx.order.updateMany({ where: { id: order.id, status: "PENDING", stockReservationStatus: "RESERVED", stockReservationExpiresAt: { lte: now } }, data: { status: "CANCELLED", stockReservationStatus: "RELEASED", stockReleasedAt: now, stockReservationExpiresAt: null } });
      if (changed.count !== 1) return false;
      for (const line of order.items) {
        if (line.variantId) await tx.productVariant.updateMany({ where: { id: line.variantId }, data: { stockQuantity: { increment: line.quantity } } });
      }
      return true;
    }, { isolationLevel: "Serializable", maxWait: 5000, timeout: 10000 });
    if (didRelease) released += 1;
  }
  return { inspected: candidates.length, released };
}
