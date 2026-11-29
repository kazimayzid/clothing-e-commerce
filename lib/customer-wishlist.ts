import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { CartServiceError } from "@/lib/customer-cart";

const wishlistSelect = {
  id: true,
  items: {
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      productId: true,
      createdAt: true,
      product: {
        select: {
          id: true,
          title: true,
          slug: true,
          price: true,
          currency: true,
          status: true,
          archivedAt: true,
          images: {
            where: { deletedAt: null, variantId: null },
            orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }, { createdAt: "asc" }],
            take: 1,
            select: { secureUrl: true },
          },
          variants: {
            where: { isActive: true, stockQuantity: { gt: 0 } },
            take: 1,
            select: { id: true },
          },
        },
      },
    },
  },
} satisfies Prisma.WishlistSelect;

type WishlistRecord = Prisma.WishlistGetPayload<{ select: typeof wishlistSelect }>;
const FALLBACK_IMAGE = "https://images.unsplash.com/photo-1581655353564-df123a1eb820?auto=format&fit=crop&w=800&q=80";

export type CustomerWishlistItem = {
  id: string;
  productId: string;
  title: string;
  slug: string;
  price: number;
  currency: string;
  imageSrc: string;
  isAvailable: boolean;
  createdAt: string;
};

export type CustomerWishlistSnapshot = { id: string; items: CustomerWishlistItem[] };

function toSnapshot(record: WishlistRecord): CustomerWishlistSnapshot {
  return {
    id: record.id,
    items: record.items.map((item) => ({
      id: item.product.id,
      productId: item.productId,
      title: item.product.title,
      slug: item.product.slug,
      price: Number(item.product.price.toFixed(2)),
      currency: item.product.currency.trim(),
      imageSrc: item.product.images[0]?.secureUrl ?? FALLBACK_IMAGE,
      isAvailable: item.product.status === "PUBLISHED" && item.product.archivedAt === null && item.product.variants.length > 0,
      createdAt: item.createdAt.toISOString(),
    })),
  };
}

async function getOrCreateWishlist(tx: Prisma.TransactionClient, userId: string) {
  return tx.wishlist.upsert({
    where: { userId },
    create: { userId },
    update: {},
    select: { id: true },
  });
}

export async function getCustomerWishlist(userId: string) {
  return prisma.$transaction(async (tx) => {
    const wishlist = await getOrCreateWishlist(tx, userId);
    return toSnapshot(await tx.wishlist.findUniqueOrThrow({ where: { id: wishlist.id }, select: wishlistSelect }));
  });
}

export async function addCustomerWishlistItem(userId: string, productId: string) {
  return prisma.$transaction(async (tx) => {
    const product = await tx.product.findFirst({
      where: { id: productId, status: "PUBLISHED", archivedAt: null },
      select: { id: true },
    });
    if (!product) throw new CartServiceError(404, "PRODUCT_UNAVAILABLE", "This product is no longer available to save.");
    const wishlist = await getOrCreateWishlist(tx, userId);
    await tx.wishlistItem.upsert({
      where: { wishlistId_productId: { wishlistId: wishlist.id, productId } },
      create: { wishlistId: wishlist.id, productId },
      update: {},
    });
    return toSnapshot(await tx.wishlist.findUniqueOrThrow({ where: { id: wishlist.id }, select: wishlistSelect }));
  });
}

export async function removeCustomerWishlistItem(userId: string, productId: string) {
  return prisma.$transaction(async (tx) => {
    const wishlist = await tx.wishlist.findUnique({ where: { userId }, select: { id: true } });
    if (!wishlist) return { id: null, items: [] } as const;
    await tx.wishlistItem.deleteMany({ where: { wishlistId: wishlist.id, productId } });
    return toSnapshot(await tx.wishlist.findUniqueOrThrow({ where: { id: wishlist.id }, select: wishlistSelect }));
  });
}

export async function clearCustomerWishlist(userId: string) {
  return prisma.$transaction(async (tx) => {
    const wishlist = await tx.wishlist.findUnique({ where: { userId }, select: { id: true } });
    if (!wishlist) return { id: null, items: [] } as const;
    await tx.wishlistItem.deleteMany({ where: { wishlistId: wishlist.id } });
    return toSnapshot(await tx.wishlist.findUniqueOrThrow({ where: { id: wishlist.id }, select: wishlistSelect }));
  });
}

export async function mergeCustomerWishlist(userId: string, productIds: string[]) {
  return prisma.$transaction(async (tx) => {
    const wishlist = await getOrCreateWishlist(tx, userId);
    const availableProducts = await tx.product.findMany({
      where: { id: { in: productIds }, status: "PUBLISHED", archivedAt: null },
      select: { id: true },
    });
    const availableIds = new Set(availableProducts.map(({ id }) => id));
    const accepted = productIds.filter((productId) => availableIds.has(productId));
    const unavailableProductIds = productIds.filter((productId) => !availableIds.has(productId));
    if (accepted.length) {
      await tx.wishlistItem.createMany({
        data: accepted.map((productId) => ({ wishlistId: wishlist.id, productId })),
        skipDuplicates: true,
      });
    }
    return {
      wishlist: toSnapshot(await tx.wishlist.findUniqueOrThrow({ where: { id: wishlist.id }, select: wishlistSelect })),
      mergedProductIds: accepted,
      unavailableProductIds,
    };
  });
}
