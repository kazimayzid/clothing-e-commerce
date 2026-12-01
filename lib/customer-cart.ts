import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { resolveCartMergeDecision } from "@/lib/cart-policy";
import { getVariantCartLineId } from "@/lib/product-selection";
import type { CartItem } from "@/types/cart";
import type { GuestCartMergeInput } from "@/lib/cart-validation";
import { hashCartMergeRequest } from "@/lib/cart-idempotency";
import { cartMergeResponseSchema } from "@/lib/cart-contract";
import { resolveCartAddResult } from "@/lib/cart-add-policy";

const cartSelect = {
  id: true,
  items: {
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      variantId: true,
      quantity: true,
      variant: {
        select: {
          id: true,
          name: true,
          sku: true,
          size: true,
          colorName: true,
          stockQuantity: true,
          isActive: true,
          priceOverride: true,
          images: {
            where: { deletedAt: null },
            orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }, { createdAt: "asc" }],
            take: 1,
            select: { secureUrl: true },
          },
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
            },
          },
        },
      },
    },
  },
} satisfies Prisma.CartSelect;

type CartRecord = Prisma.CartGetPayload<{ select: typeof cartSelect }>;

const variantSelect = {
  id: true,
  name: true,
  sku: true,
  size: true,
  colorName: true,
  stockQuantity: true,
  isActive: true,
  priceOverride: true,
  product: {
    select: {
      id: true,
      title: true,
      slug: true,
      price: true,
      currency: true,
      status: true,
      archivedAt: true,
    },
  },
} satisfies Prisma.ProductVariantSelect;

type VariantRecord = Prisma.ProductVariantGetPayload<{ select: typeof variantSelect }>;

const EMPTY_CART_IMAGE = "https://images.unsplash.com/photo-1581655353564-df123a1eb820?auto=format&fit=crop&w=800&q=80";

export class CartServiceError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "CartServiceError";
  }
}

export type CartSnapshot = { id: string | null; items: CartItem[] };

export type CartMergeLineResult = {
  variantId: string;
  state: "merged" | "unchanged" | "unavailable" | "rejected";
  addedQuantity: number;
  finalQuantity: number | null;
  reason?: string;
};

function variantAvailability(variant: Pick<VariantRecord, "isActive" | "stockQuantity" | "product">) {
  return variant.isActive
    && variant.product.status === "PUBLISHED"
    && variant.product.archivedAt === null;
}

function toCartSnapshot(record: CartRecord): CartSnapshot {
  return {
    id: record.id,
    items: record.items.map((entry) => {
      const { variantId, quantity, variant } = entry;
      const available = variantAvailability(variant) && variant.stockQuantity >= quantity;
      const availabilityMessage = !variant.isActive || variant.product.status !== "PUBLISHED" || variant.product.archivedAt
        ? "This product option is no longer available. Remove it or review the product."
        : variant.stockQuantity < quantity
          ? `Only ${variant.stockQuantity} item${variant.stockQuantity === 1 ? " is" : "s are"} currently available. Reduce the quantity to continue.`
          : undefined;
      const selectedOptions = {
        ...(variant.colorName ? { color: variant.colorName } : {}),
        ...(variant.size ? { size: variant.size } : {}),
      };
      return {
        id: getVariantCartLineId(variant.product.id, variantId),
        productId: variant.product.id,
        variantId,
        sku: variant.sku ?? undefined,
        currency: variant.product.currency.trim(),
        selectedOptions,
        title: variant.product.title,
        variant: [variant.colorName, variant.size].filter(Boolean).join(" / ") || variant.name,
        price: Number((variant.priceOverride ?? variant.product.price).toFixed(2)),
        quantity,
        imageSrc: variant.images[0]?.secureUrl ?? variant.product.images[0]?.secureUrl ?? EMPTY_CART_IMAGE,
        slug: variant.product.slug,
        stockQuantity: variant.stockQuantity,
        isAvailable: available,
        availabilityMessage,
      } satisfies CartItem;
    }),
  };
}

async function getOrCreateCartId(tx: Prisma.TransactionClient, userId: string) {
  const cart = await tx.cart.upsert({
    where: { userId },
    create: { userId },
    update: {},
    select: { id: true },
  });
  return cart.id;
}

async function loadCart(tx: Prisma.TransactionClient, userId: string): Promise<CartSnapshot> {
  const cartId = await getOrCreateCartId(tx, userId);
  const cart = await tx.cart.findUniqueOrThrow({ where: { id: cartId }, select: cartSelect });
  return toCartSnapshot(cart);
}

async function loadExistingCart(tx: Prisma.TransactionClient, userId: string): Promise<CartSnapshot> {
  const cart = await tx.cart.findUnique({ where: { userId }, select: cartSelect });
  return cart ? toCartSnapshot(cart) : { id: null, items: [] };
}

async function findVariant(tx: Prisma.TransactionClient, variantId: string) {
  return tx.productVariant.findUnique({ where: { id: variantId }, select: variantSelect });
}

function assertPurchasable(variant: VariantRecord | null, quantity: number) {
  if (!variant || !variantAvailability(variant)) {
    throw new CartServiceError(409, "VARIANT_UNAVAILABLE", "This product option is no longer available.");
  }
  if (variant.stockQuantity < quantity) {
    throw new CartServiceError(409, "INSUFFICIENT_STOCK", `Only ${variant.stockQuantity} item${variant.stockQuantity === 1 ? " is" : "s are"} available for this option.`);
  }
  return variant;
}

function isRetryableTransactionError(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError
    && (error.code === "P2034" || error.code === "P2002");
}

async function serializable<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await prisma.$transaction(work, {
        isolationLevel: "Serializable",
        maxWait: 5000,
        timeout: 10000,
      });
    } catch (error) {
      if (!isRetryableTransactionError(error) || attempt === 2) throw error;
      await new Promise((resolve) => setTimeout(resolve, 20 * (attempt + 1)));
    }
  }
  throw new CartServiceError(409, "CART_CONFLICT", "The cart changed while saving. Refresh and try again.");
}

export async function getCustomerCart(userId: string) {
  return prisma.$transaction((tx) => loadCart(tx, userId), { isolationLevel: "ReadCommitted" });
}

export async function addCustomerCartItem(userId: string, variantId: string, quantity: number) {
  return serializable(async (tx) => {
    const cartId = await getOrCreateCartId(tx, userId);
    const variant = await findVariant(tx, variantId);
    if (!variant || !variantAvailability(variant)) assertPurchasable(variant, quantity);
    const existing = await tx.cartItem.findUnique({
      where: { cartId_variantId: { cartId, variantId } },
      select: { variantId: true },
    });
    if (resolveCartAddResult(existing?.variantId, variantId) === "already-added") {
      return { cart: await loadCart(tx, userId), addResult: "already-added" as const };
    }
    const purchasableVariant = assertPurchasable(variant, quantity);
    const item = await tx.cartItem.create({
      data: { cartId, variantId, quantity },
      select: { quantity: true },
    });
    if (item.quantity > 100) {
      throw new CartServiceError(409, "CART_QUANTITY_LIMIT", "A cart line cannot exceed 100 items.");
    }
    if (item.quantity > purchasableVariant.stockQuantity) {
      throw new CartServiceError(409, "INSUFFICIENT_STOCK", `Only ${purchasableVariant.stockQuantity} item${purchasableVariant.stockQuantity === 1 ? " is" : "s are"} available for this option.`);
    }
    const totals = await tx.cartItem.aggregate({
      where: { cartId },
      _sum: { quantity: true },
      _count: { _all: true },
    });
    if (totals._count._all > 100) {
      throw new CartServiceError(409, "CART_LINE_LIMIT", "A cart can contain up to 100 different product options.");
    }
    if ((totals._sum.quantity ?? 0) > 1000) {
      throw new CartServiceError(409, "CART_UNIT_LIMIT", "A cart can contain up to 1,000 items in total.");
    }
    return { cart: await loadCart(tx, userId), addResult: "added" as const };
  });
}

export async function setCustomerCartItemQuantity(userId: string, variantId: string, quantity: number) {
  return serializable(async (tx) => {
    const cartId = await getOrCreateCartId(tx, userId);
    const existing = await tx.cartItem.findUnique({
      where: { cartId_variantId: { cartId, variantId } },
      select: { id: true, quantity: true },
    });
    if (!existing) throw new CartServiceError(404, "CART_ITEM_NOT_FOUND", "This item is no longer in your bag.");

    const variant = await findVariant(tx, variantId);
    const purchasable = variant ? variantAvailability(variant) : false;
    if (!purchasable && quantity >= existing.quantity) {
      throw new CartServiceError(409, "VARIANT_UNAVAILABLE", "This option is unavailable. You can reduce its quantity or remove it.");
    }
    if (purchasable && variant && quantity > variant.stockQuantity) {
      throw new CartServiceError(409, "INSUFFICIENT_STOCK", `Only ${variant.stockQuantity} item${variant.stockQuantity === 1 ? " is" : "s are"} available for this option.`);
    }

    if (quantity > 0) {
      const totals = await tx.cartItem.aggregate({
        where: { cartId },
        _sum: { quantity: true },
        _count: { _all: true },
      });
      const totalAfterUpdate = (totals._sum.quantity ?? 0) - existing.quantity + quantity;
      if (totalAfterUpdate > 1000) {
        throw new CartServiceError(409, "CART_UNIT_LIMIT", "A cart can contain up to 1,000 items in total.");
      }
    }

    await tx.cartItem.update({ where: { id: existing.id }, data: { quantity } });
    return loadCart(tx, userId);
  });
}

export async function removeCustomerCartItem(userId: string, variantId: string) {
  return prisma.$transaction(async (tx) => {
    const cart = await tx.cart.findUnique({ where: { userId }, select: { id: true } });
    if (!cart) return { id: null, items: [] } satisfies CartSnapshot;
    await tx.cartItem.deleteMany({ where: { cartId: cart.id, variantId } });
    return loadCart(tx, userId);
  });
}

export async function clearCustomerCart(userId: string) {
  return prisma.$transaction(async (tx) => {
    const cart = await tx.cart.findUnique({ where: { userId }, select: { id: true } });
    if (cart) await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
    return loadExistingCart(tx, userId);
  });
}

export async function mergeGuestCart(userId: string, input: GuestCartMergeInput) {
  const requestHash = hashCartMergeRequest(input.items);
  return serializable(async (tx) => {
    const priorReceipt = await tx.cartMergeReceipt.findUnique({
      where: { userId_operationId: { userId, operationId: input.operationId } },
      select: { requestHash: true, result: true },
    });
    if (priorReceipt) {
      if (priorReceipt.requestHash !== requestHash) {
        throw new CartServiceError(409, "CART_MERGE_IDEMPOTENCY_CONFLICT", "This merge operation ID was already used with different cart data.");
      }
      const replay = cartMergeResponseSchema.safeParse(priorReceipt.result);
      if (!replay.success) {
        throw new CartServiceError(500, "CART_MERGE_RECEIPT_INVALID", "The saved cart merge result could not be verified.");
      }
      return replay.data;
    }

    const cartId = await getOrCreateCartId(tx, userId);
    const results: CartMergeLineResult[] = [];

    for (const guestItem of input.items) {
      const variant = await findVariant(tx, guestItem.variantId);
      const existing = await tx.cartItem.findUnique({
        where: { cartId_variantId: { cartId, variantId: guestItem.variantId } },
        select: { id: true, quantity: true },
      });
      const currentQuantity = existing?.quantity ?? 0;
      const decision = resolveCartMergeDecision({
        currentQuantity,
        expectedQuantity: guestItem.expectedQuantity,
        guestQuantity: guestItem.quantity,
        stockQuantity: variant?.stockQuantity ?? 0,
        isAvailable: Boolean(variant && variantAvailability(variant)),
      });

      if (decision.kind === "unavailable") {
        results.push({ variantId: guestItem.variantId, state: "unavailable", addedQuantity: 0, finalQuantity: existing?.quantity ?? null, reason: decision.reason });
        continue;
      }
      if (decision.kind === "conflict") {
        results.push({ variantId: guestItem.variantId, state: "rejected", addedQuantity: 0, finalQuantity: existing?.quantity ?? null, reason: decision.reason });
        continue;
      }
      if (decision.kind === "already-applied") {
        // Preserve the applied delta so the client can safely clear the guest
        // quantity even when the first response was lost and this is a retry.
        results.push({ variantId: guestItem.variantId, state: "unchanged", addedQuantity: decision.targetQuantity - guestItem.expectedQuantity, finalQuantity: decision.targetQuantity, reason: "This merge was already applied." });
        continue;
      }

      const totals = await tx.cartItem.aggregate({
        where: { cartId },
        _sum: { quantity: true },
        _count: { _all: true },
      });
      const totalUnits = totals._sum.quantity ?? 0;
      const isNewLine = !existing;
      const remainingUnits = 1000 - totalUnits;
      if ((isNewLine && totals._count._all >= 100) || remainingUnits <= 0) {
        results.push({ variantId: guestItem.variantId, state: "rejected", addedQuantity: 0, finalQuantity: existing?.quantity ?? null, reason: isNewLine && totals._count._all >= 100 ? "The account cart already contains the maximum of 100 different product options." : "The account cart already contains the maximum of 1,000 items." });
        continue;
      }
      const boundedTarget = Math.min(decision.targetQuantity, currentQuantity + remainingUnits);
      if (boundedTarget <= currentQuantity) {
        results.push({ variantId: guestItem.variantId, state: "rejected", addedQuantity: 0, finalQuantity: existing?.quantity ?? null, reason: "There is no remaining cart capacity for this item." });
        continue;
      }

      if (existing) {
        await tx.cartItem.update({ where: { id: existing.id }, data: { quantity: boundedTarget } });
      } else {
        await tx.cartItem.create({ data: { cartId, variantId: guestItem.variantId, quantity: boundedTarget } });
      }
      results.push({
        variantId: guestItem.variantId,
        state: "merged",
        addedQuantity: boundedTarget - currentQuantity,
        finalQuantity: boundedTarget,
        ...(decision.adjusted || boundedTarget < decision.targetQuantity ? { reason: `Quantity adjusted to ${boundedTarget} to fit current stock and cart limits.` } : {}),
      });
    }

    const response = {
      cart: await loadCart(tx, userId),
      results,
      totals: {
        merged: results.filter(({ state }) => state === "merged").length,
        unchanged: results.filter(({ state }) => state === "unchanged").length,
        unavailable: results.filter(({ state }) => state === "unavailable").length,
        rejected: results.filter(({ state }) => state === "rejected").length,
        adjusted: results.filter(({ state, reason }) => state === "merged" && Boolean(reason)).length,
      },
    };
    const jsonResult = JSON.stringify(response);
    if (!jsonResult) throw new CartServiceError(500, "CART_MERGE_RESULT_INVALID", "The cart merge result could not be saved.");
    await tx.cartMergeReceipt.create({
      data: {
        userId,
        operationId: input.operationId,
        requestHash,
        result: JSON.parse(jsonResult) as Prisma.InputJsonValue,
      },
    });
    return response;
  });
}
