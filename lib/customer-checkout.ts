import "server-only";

import { randomUUID } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { CartServiceError } from "@/lib/customer-cart";
import { getCheckoutConfig } from "@/lib/checkout-config";
import { createGuestOrderToken, GUEST_ORDER_PROOF_TTL_MS, hashGuestOrderToken } from "@/lib/guest-order-access";
import { withSerializableRetry } from "@/lib/serializable-retry";
import { checkoutIdempotencyKey, checkoutRequestHash, isCheckoutRequestReplay } from "@/lib/checkout-idempotency";
import type { CheckoutRequest } from "@/lib/checkout-validation";
import { redeemCouponInTransaction } from "@/lib/coupon-service";

const MAX_UNIT_PRICE = new Prisma.Decimal("99999999.99");
const MAX_ORDER_AMOUNT = new Prisma.Decimal("9999999999.99");

function canonicalCheckout(input: CheckoutRequest, lines: { variantId: string; quantity: number }[], email: string) {
  return JSON.stringify({
    contactName: input.contactName.trim(), contactEmail: email.trim().toLowerCase(), contactPhone: input.contactPhone.trim(),
    shipping: input.shipping, couponCode: input.couponCode ?? null, lines: [...lines].sort((a, b) => a.variantId.localeCompare(b.variantId)),
  });
}

export async function createCustomerOrder(input: CheckoutRequest, userId: string | null, guestSessionCookieToken: string | null) {
  const config = getCheckoutConfig(process.env);
  if (!config) throw new CartServiceError(503, "CHECKOUT_NOT_CONFIGURED", "Checkout shipping settings are not configured yet.");
  const rawGuestSessionToken = guestSessionCookieToken;
  let createdOrderNumber = "";
  let guestAccessProof: string | null = null;

  const result = await withSerializableRetry(() => prisma.$transaction(async (tx) => {
    createdOrderNumber = "";
    guestAccessProof = null;
    let customer = null as { id: string; name: string; email: string; profileStatus: string | null; active: boolean; scopes: string[] } | null;
    if (userId) {
      const user = await tx.user.findUnique({ where: { id: userId }, select: { id: true, name: true, email: true, isActive: true, customerProfile: { select: { status: true } }, roles: { select: { role: { select: { scope: true } } } } } });
      if (!user || !user.isActive || user.customerProfile?.status === "BLOCKED" || !user.roles.some(({ role }) => role.scope === "CUSTOMER") || user.roles.some(({ role }) => role.scope === "ADMIN")) {
        throw new CartServiceError(403, "CUSTOMER_ACCESS_REQUIRED", "An active customer account is required to place this order.");
      }
      if (!user.customerProfile) await tx.customerProfile.upsert({ where: { userId }, update: {}, create: { userId } });
      customer = { id: user.id, name: user.name, email: user.email, profileStatus: user.customerProfile?.status ?? null, active: user.isActive, scopes: user.roles.map(({ role }) => role.scope) };
    }

    let guestSessionId: string | null = null;
    if (!userId) {
      if (!rawGuestSessionToken) throw new CartServiceError(428, "GUEST_SESSION_REQUIRED", "Start a guest checkout session, then try placing the order again.");
      const now = new Date();
      const priorHash = hashGuestOrderToken(rawGuestSessionToken);
      const existing = await tx.guestCheckoutSession.findFirst({ where: { tokenHash: priorHash, expiresAt: { gt: now }, revokedAt: null }, select: { id: true } });
      if (!existing) throw new CartServiceError(409, "GUEST_SESSION_EXPIRED", "Your guest checkout session expired. Reload checkout to start a new secure session.");
      guestSessionId = existing.id;
    }

    const ownerKey = userId ? `user:${userId}` : `guest:${guestSessionId}`;
    const idempotencyKey = checkoutIdempotencyKey(ownerKey, input.idempotencyKey);
    const requestHash = checkoutRequestHash(ownerKey, canonicalCheckout(input, input.items, customer?.email ?? input.contactEmail));
    const existingOrder = await tx.order.findUnique({ where: { checkoutIdempotencyKey: idempotencyKey }, select: { id: true, orderNumber: true, checkoutRequestHash: true } });
    if (existingOrder) {
      if (!isCheckoutRequestReplay(existingOrder.checkoutRequestHash, requestHash)) throw new CartServiceError(409, "IDEMPOTENCY_CONFLICT", "This checkout key was already used for different order details.");
      createdOrderNumber = existingOrder.orderNumber;
      return { id: existingOrder.id, orderNumber: existingOrder.orderNumber, replayed: true };
    }

    const lines = userId
      ? (await tx.cart.findUnique({ where: { userId }, select: { items: { select: { variantId: true, quantity: true } } } }))?.items ?? []
      : input.items;
    if (!lines.length) throw new CartServiceError(400, "EMPTY_CART", "Your cart is empty.");
    if (lines.length > 100 || lines.reduce((total, line) => total + line.quantity, 0) > 1000) throw new CartServiceError(400, "ORDER_LIMIT_EXCEEDED", "This order exceeds the allowed line or quantity limits.");
    const orderIndependentLines = (values: { variantId: string; quantity: number }[]) => JSON.stringify([...values].sort((a, b) => a.variantId.localeCompare(b.variantId)));
    if (userId && orderIndependentLines(lines) !== orderIndependentLines(input.items)) throw new CartServiceError(409, "CART_CHANGED", "Your account cart changed. Refresh it and try again.");

    const variants = await tx.productVariant.findMany({
      where: { id: { in: lines.map((line) => line.variantId) }, isActive: true, stockQuantity: { gt: 0 }, product: { status: "PUBLISHED", archivedAt: null } },
      select: { id: true, name: true, sku: true, size: true, colorName: true, stockQuantity: true, priceOverride: true, product: { select: { id: true, title: true, slug: true, categoryId: true, price: true, currency: true, images: { where: { deletedAt: null, variantId: null }, orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }], take: 1, select: { id: true, secureUrl: true } } } }, images: { where: { deletedAt: null }, orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }], take: 1, select: { id: true, secureUrl: true } } },
    });
    if (variants.length !== lines.length) throw new CartServiceError(409, "VARIANT_UNAVAILABLE", "One or more selected product options are unavailable.");
    const lineByVariant = new Map(lines.map((line) => [line.variantId, line]));
    const currencies = new Set(variants.map(({ product }) => product.currency.trim().toUpperCase()));
    if (currencies.size !== 1) throw new CartServiceError(409, "MIXED_CURRENCY", "All items in one order must use the same currency.");
    const currency = [...currencies][0];
    if (!currency || !/^[A-Z]{3}$/.test(currency)) throw new CartServiceError(409, "INVALID_CURRENCY", "The selected products have an invalid currency configuration.");

    const configuredShippingAmount = new Prisma.Decimal(config.shippingAmount).toDecimalPlaces(2);
    const lineSnapshots = variants.map((variant) => {
      const line = lineByVariant.get(variant.id)!;
      if (line.quantity > 100 || variant.stockQuantity < line.quantity) throw new CartServiceError(409, "INSUFFICIENT_STOCK", `${variant.product.title} has insufficient stock for the requested quantity.`);
      const unitPrice = variant.priceOverride ?? variant.product.price;
      if (unitPrice.isNegative() || unitPrice.greaterThan(MAX_UNIT_PRICE)) throw new CartServiceError(409, "INVALID_PRICE", `${variant.product.title} has an invalid price configuration.`);
      const lineTotal = unitPrice.mul(line.quantity).toDecimalPlaces(2);
      const image = variant.images[0] ?? variant.product.images[0] ?? null;
      return { variant, quantity: line.quantity, unitPrice, lineTotal, image };
    });
    const subtotal = lineSnapshots.reduce((total, line) => total.add(line.lineTotal), new Prisma.Decimal(0)).toDecimalPlaces(2);
    const coupon = input.couponCode ? await redeemCouponInTransaction(tx, {
      code: input.couponCode,
      userId,
      guestSessionId,
      currency,
      shippingAmount: configuredShippingAmount,
      lines: lineSnapshots.map(({ variant, quantity, unitPrice }) => ({ productId: variant.product.id, categoryId: variant.product.categoryId, quantity, unitPrice })),
    }) : null;
    const shippingAmount = coupon?.shippingAmount ?? configuredShippingAmount;
    const couponDiscountAmount = coupon?.discountAmount ?? new Prisma.Decimal(0);
    const productDiscountAmount = coupon?.productDiscountAmount ?? new Prisma.Decimal(0);
    // Tax is not part of the current checkout release; keep the legacy order column at zero.
    const taxAmount = new Prisma.Decimal(0);
    const total = subtotal.sub(productDiscountAmount).add(shippingAmount).toDecimalPlaces(2);
    if (productDiscountAmount.greaterThan(subtotal) || total.isNegative()) throw new CartServiceError(409, "INVALID_COUPON_TOTAL", "The coupon would create an invalid order total.");
    if (total.greaterThan(MAX_ORDER_AMOUNT)) throw new CartServiceError(400, "ORDER_TOTAL_LIMIT", "This order total exceeds the supported maximum.");

    for (const line of lineSnapshots) {
      const reserved = await tx.productVariant.updateMany({ where: { id: line.variant.id, isActive: true, stockQuantity: { gte: line.quantity }, product: { status: "PUBLISHED", archivedAt: null } }, data: { stockQuantity: { decrement: line.quantity } } });
      if (reserved.count !== 1) throw new CartServiceError(409, "INSUFFICIENT_STOCK", `${line.variant.product.title} stock changed. Refresh your cart and try again.`);
    }

    createdOrderNumber = `LC-${randomUUID().slice(0, 12).toUpperCase()}`;
    const createdOrder = await tx.order.create({
      data: {
        orderNumber: createdOrderNumber,
        checkoutIdempotencyKey: idempotencyKey,
        checkoutRequestHash: requestHash,
        userId,
        guestSessionId,
        status: "PENDING",
        paymentStatus: "UNPAID",
        paymentMethod: null,
        contactName: input.contactName.trim(),
        contactEmail: (customer?.email ?? input.contactEmail).trim().toLowerCase(),
        contactPhone: input.contactPhone.trim(),
        shippingName: input.shipping.name,
        shippingPhone: input.shipping.phone,
        shippingCountry: input.shipping.country,
        shippingState: input.shipping.state ?? null,
        shippingCity: input.shipping.city,
        shippingPostalCode: input.shipping.postalCode,
        shippingAddressLine1: input.shipping.addressLine1,
        shippingAddressLine2: input.shipping.addressLine2 ?? null,
        currency,
        itemsSubtotal: subtotal,
        itemDiscountTotal: new Prisma.Decimal(0),
        orderDiscountAmount: couponDiscountAmount,
        couponId: coupon?.coupon.id ?? null,
        couponCode: coupon?.code ?? null,
        couponDiscountType: coupon?.discountType ?? null,
        couponEligibleSubtotal: coupon?.eligibleSubtotal ?? new Prisma.Decimal(0),
        couponDiscountAmount,
        shippingAmount,
        taxAmount,
        total,
        stockReservationStatus: "RESERVED",
        stockReservedAt: new Date(),
        stockReservationExpiresAt: new Date(Date.now() + 30 * 60 * 1000),
        items: { create: lineSnapshots.map(({ variant, quantity, unitPrice, lineTotal, image }) => ({ productId: variant.product.id, variantId: variant.id, productTitle: variant.product.title, productSlug: variant.product.slug, productImageUrl: image?.secureUrl ?? null, productImageId: image?.id ?? null, sku: variant.sku, variantName: [variant.colorName, variant.size].filter(Boolean).join(" / ") || variant.name, selectedOptions: { ...(variant.colorName ? { color: variant.colorName } : {}), ...(variant.size ? { size: variant.size } : {}) } as Prisma.InputJsonValue, quantity, unitPrice, itemDiscountAmount: new Prisma.Decimal(0), lineTotal })) },
      },
      select: { id: true, orderNumber: true },
    });
    if (coupon) await tx.couponRedemption.create({ data: { couponId: coupon.coupon.id, orderId: createdOrder.id, customerId: userId, guestSessionId: userId ? null : guestSessionId, couponCode: coupon.code, discountType: coupon.discountType, discountAmount: couponDiscountAmount, eligibleSubtotal: coupon.eligibleSubtotal, currency } });
    if (!userId) {
      const access = createGuestOrderToken();
      guestAccessProof = access.token;
      await tx.guestOrderAccess.create({ data: { orderId: createdOrder.id, tokenHash: access.hash, expiresAt: new Date(Date.now() + GUEST_ORDER_PROOF_TTL_MS) } });
    }
    if (userId) await tx.cartItem.deleteMany({ where: { cart: { userId } } });
    return { ...createdOrder, replayed: false };
  }, { isolationLevel: "Serializable", maxWait: 5000, timeout: 20000 }));

  return { ...result, guestAccessProof };
}

