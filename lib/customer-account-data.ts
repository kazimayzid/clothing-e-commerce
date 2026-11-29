import "server-only";

import { prisma } from "@/lib/prisma";
import { toCustomerOrderView } from "@/lib/customer-order-view";

const orderSelect = {
  id: true, orderNumber: true, createdAt: true, status: true, paymentStatus: true, currency: true,
  itemsSubtotal: true, shippingAmount: true, taxAmount: true, total: true,
  contactName: true, contactEmail: true, contactPhone: true,
  shippingName: true, shippingPhone: true, shippingCountry: true, shippingState: true, shippingCity: true,
  shippingPostalCode: true, shippingAddressLine1: true, shippingAddressLine2: true,
  items: { orderBy: { createdAt: "asc" as const }, select: { id: true, productId: true, productSlug: true, productTitle: true, productImageUrl: true, sku: true, variantName: true, selectedOptions: true, quantity: true, unitPrice: true, lineTotal: true } },
} as const;

export async function getCustomerOrders(userId: string) {
  const orders = await prisma.order.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, select: orderSelect });
  return orders.map(toCustomerOrderView);
}

export async function getCustomerOrder(userId: string, orderId: string) {
  const order = await prisma.order.findFirst({ where: { id: orderId, userId }, select: orderSelect });
  return order ? toCustomerOrderView(order) : null;
}

export async function getCustomerAccountOverview(userId: string) {
  const [user, orderCount, activeOrderCount, deliveredOrderCount, wishlist, cart, defaultAddress, recentOrders] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true, email: true, emailVerified: true, createdAt: true, customerProfile: { select: { phone: true } } } }),
    prisma.order.count({ where: { userId } }),
    prisma.order.count({ where: { userId, status: { in: ["PENDING", "CONFIRMED", "PROCESSING", "SHIPPED"] } } }),
    prisma.order.count({ where: { userId, status: "DELIVERED" } }),
    prisma.wishlist.findUnique({ where: { userId }, select: { items: { orderBy: { createdAt: "desc" }, take: 3, select: { product: { select: { id: true, title: true, slug: true, price: true, currency: true, images: { where: { deletedAt: null, variantId: null }, orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }], take: 1, select: { secureUrl: true } } } } } } } }),
    prisma.cart.findUnique({ where: { userId }, select: { items: { select: { quantity: true } } } }),
    prisma.customerAddress.findFirst({ where: { userId, isDefault: true } }),
    prisma.order.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 3, select: orderSelect }),
  ]);
  if (!user) return null;
  return {
    profile: { id: user.id, name: user.name, email: user.email, emailVerified: user.emailVerified, phone: user.customerProfile?.phone ?? null, createdAt: user.createdAt.toISOString() },
    stats: { orderCount, activeOrderCount, deliveredOrderCount, wishlistCount: await prisma.wishlistItem.count({ where: { wishlist: { userId } } }), cartCount: cart?.items.reduce((total, item) => total + item.quantity, 0) ?? 0 },
    defaultAddress,
    recentOrders: recentOrders.map(toCustomerOrderView),
    wishlistItems: wishlist?.items.map(({ product }) => ({ id: product.id, title: product.title, slug: product.slug, price: Number(product.price.toFixed(2)), currency: product.currency.trim(), imageSrc: product.images[0]?.secureUrl ?? "/images/product-placeholder.svg" })) ?? [],
  };
}
