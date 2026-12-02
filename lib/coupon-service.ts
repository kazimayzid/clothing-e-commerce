import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { appendAdminAuditLog } from "@/lib/admin-audit";
import { getDescendantCategoryIds } from "@/lib/category-tree";
import { getCheckoutConfig } from "@/lib/checkout-config";
import { calculateCouponDiscount, calculateCouponOrderTotal, couponProductEligibility, couponValidityError, normalizeCouponCode, requiresConfiguredShipping } from "@/lib/coupon-policy";
import { getEligibleCouponManagerIds } from "@/lib/coupon-assignment";
import { getCouponAssignmentChanges } from "@/lib/coupon-assignment-policy";
import { hasExactlyOneCouponRedeemer } from "@/lib/coupon-redemption-policy";
import { CartServiceError } from "@/lib/customer-cart";
import type { AdminAccessContext } from "@/lib/admin-access";
import type { CouponConfigInput } from "@/lib/coupon-validation";

const couponInclude = { products: true, categories: true, assignments: { include: { user: { select: { id: true, name: true, email: true, isProtectedSuperAdmin: true } } } }, _count: { select: { redemptions: true } } } satisfies Prisma.CouponInclude;

function couponSnapshot(coupon: { id: string; code: string; name: string; discountType: string; discountValue: Prisma.Decimal; currency: string | null; minimumSubtotal: Prisma.Decimal; maximumDiscountAmount: Prisma.Decimal | null; startsAt: Date; expiresAt: Date; usageLimit: number | null; usageCount: number; perCustomerUsageLimit: number | null; firstOrderOnly: boolean; allowGuestCustomers: boolean; isActive: boolean; archivedAt: Date | null; assignments: { userId: string; user: { id: string; name: string; email: string; isProtectedSuperAdmin: boolean } }[] }) {
  return { id: coupon.id, code: coupon.code, name: coupon.name, discountType: coupon.discountType, discountValue: coupon.discountValue.toFixed(2), currency: coupon.currency, minimumSubtotal: coupon.minimumSubtotal.toFixed(2), maximumDiscountAmount: coupon.maximumDiscountAmount?.toFixed(2) ?? null, startsAt: coupon.startsAt.toISOString(), expiresAt: coupon.expiresAt.toISOString(), usageLimit: coupon.usageLimit, usageCount: coupon.usageCount, perCustomerUsageLimit: coupon.perCustomerUsageLimit, firstOrderOnly: coupon.firstOrderOnly, allowGuestCustomers: coupon.allowGuestCustomers, isActive: coupon.isActive, archivedAt: coupon.archivedAt?.toISOString() ?? null, assignments: coupon.assignments.map(({ user }) => ({ id: user.id, name: user.name, email: user.email, isProtectedSuperAdmin: user.isProtectedSuperAdmin })) };
}

function relationRules(input: CouponConfigInput) {
  return [
    ...input.includedProductIds.map((productId) => ({ productId, ruleType: "INCLUDE" as const })),
    ...input.excludedProductIds.map((productId) => ({ productId, ruleType: "EXCLUDE" as const })),
  ];
}

function categoryRules(input: CouponConfigInput) {
  return [
    ...input.includedCategoryIds.map((categoryId) => ({ categoryId, ruleType: "INCLUDE" as const })),
    ...input.excludedCategoryIds.map((categoryId) => ({ categoryId, ruleType: "EXCLUDE" as const })),
  ];
}

export async function listAdminCoupons(input: { page: number; pageSize: number; q?: string; status: "ALL" | "ACTIVE" | "INACTIVE" | "ARCHIVED"; discountType?: "PERCENTAGE" | "FIXED_AMOUNT" | "FREE_SHIPPING" }) {
  const where: Prisma.CouponWhereInput = {
    ...(input.q ? { OR: [{ code: { contains: normalizeCouponCode(input.q) } }, { name: { contains: input.q, mode: "insensitive" } }] } : {}),
    ...(input.status === "ARCHIVED" ? { archivedAt: { not: null } } : input.status === "ACTIVE" ? { archivedAt: null, isActive: true } : input.status === "INACTIVE" ? { archivedAt: null, isActive: false } : {}),
    ...(input.discountType ? { discountType: input.discountType } : {}),
  };
  const [coupons, total] = await Promise.all([
    prisma.coupon.findMany({ where, include: couponInclude, orderBy: [{ createdAt: "desc" }, { id: "asc" }], skip: (input.page - 1) * input.pageSize, take: input.pageSize }),
    prisma.coupon.count({ where }),
  ]);
  return { coupons, pagination: { page: input.page, pageSize: input.pageSize, total, totalPages: Math.ceil(total / input.pageSize) } };
}

function couponWriteData(input: CouponConfigInput) {
  return {
    code: normalizeCouponCode(input.code), name: input.name.trim(), description: input.description?.trim() || null,
    discountType: input.discountType, discountValue: new Prisma.Decimal(input.discountValue ?? "0"), currency: input.currency ?? null,
    minimumSubtotal: new Prisma.Decimal(input.minimumSubtotal), maximumDiscountAmount: input.maximumDiscountAmount ? new Prisma.Decimal(input.maximumDiscountAmount) : null,
    startsAt: new Date(input.startsAt), expiresAt: new Date(input.expiresAt), usageLimit: input.usageLimit ?? null,
    perCustomerUsageLimit: input.perCustomerUsageLimit ?? null, firstOrderOnly: input.firstOrderOnly,
    allowGuestCustomers: input.allowGuestCustomers, isActive: input.isActive,
  };
}

export async function saveAdminCoupon(input: CouponConfigInput, actor: AdminAccessContext, request: Request, couponId?: string) {
  const code = normalizeCouponCode(input.code);
  const [products, categories] = await Promise.all([
    input.includedProductIds.length || input.excludedProductIds.length ? prisma.product.count({ where: { id: { in: [...input.includedProductIds, ...input.excludedProductIds] } } }) : Promise.resolve(0),
    input.includedCategoryIds.length || input.excludedCategoryIds.length ? prisma.productCategory.count({ where: { id: { in: [...input.includedCategoryIds, ...input.excludedCategoryIds] } } }) : Promise.resolve(0),
  ]);
  if (products !== new Set([...input.includedProductIds, ...input.excludedProductIds]).size || categories !== new Set([...input.includedCategoryIds, ...input.excludedCategoryIds]).size) {
    throw new CartServiceError(400, "COUPON_RULE_TARGET_INVALID", "One or more selected product or category rules are no longer available.");
  }
  return prisma.$transaction(async (tx) => {
    const before = couponId ? await tx.coupon.findUnique({ where: { id: couponId }, include: couponInclude }) : null;
    if (couponId && !before) throw new CartServiceError(404, "COUPON_NOT_FOUND", "Coupon not found.");
    if (!input.assignedSuperAdminIds.length) throw new CartServiceError(400, "COUPON_MANAGER_REQUIRED", "Assign at least one eligible Super Admin to this coupon.");
    const eligibleManagerIds = await getEligibleCouponManagerIds(tx);
    const existingManagerIds = new Set(before?.assignments.map(({ userId }) => userId) ?? []);
    const assignmentChanges = getCouponAssignmentChanges({ requestedUserIds: input.assignedSuperAdminIds, eligibleUserIds: eligibleManagerIds, existingUserIds: existingManagerIds });
    if (assignmentChanges.unauthorizedUserIds.length) throw new CartServiceError(403, "COUPON_MANAGER_NOT_ELIGIBLE", "One or more selected Super Admins are not currently authorized to manage coupons.");
    if (before && input.usageLimit !== null && input.usageLimit !== undefined && input.usageLimit < before.usageCount) {
      throw new CartServiceError(409, "COUPON_LIMIT_BELOW_USAGE", "Usage limit cannot be lower than the coupon's existing redemption count.");
    }
    const data = couponWriteData(input);
    const saved = couponId
      ? await tx.coupon.update({ where: { id: couponId }, data, include: couponInclude })
      : await tx.coupon.create({ data, include: couponInclude });
    await tx.couponProduct.deleteMany({ where: { couponId: saved.id } });
    await tx.couponCategory.deleteMany({ where: { couponId: saved.id } });
    if (relationRules(input).length) await tx.couponProduct.createMany({ data: relationRules(input).map((rule) => ({ couponId: saved.id, ...rule })) });
    if (categoryRules(input).length) await tx.couponCategory.createMany({ data: categoryRules(input).map((rule) => ({ couponId: saved.id, ...rule })) });
    await tx.couponAssignment.deleteMany({ where: { couponId: saved.id, userId: { notIn: input.assignedSuperAdminIds } } });
    const addedManagerIds = assignmentChanges.addedUserIds;
    if (addedManagerIds.length) await tx.couponAssignment.createMany({ data: addedManagerIds.map((userId) => ({ couponId: saved.id, userId, assignedById: actor.userId })) });
    const updated = await tx.coupon.findUniqueOrThrow({ where: { id: saved.id }, include: couponInclude });
    const beforeIds = new Set(before?.assignments.map(({ userId }) => userId) ?? []);
    const afterIds = new Set(updated.assignments.map(({ userId }) => userId));
    const assignmentChanged = beforeIds.size !== afterIds.size || [...beforeIds].some((userId) => !afterIds.has(userId));
    await appendAdminAuditLog(tx, { actor, action: couponId ? "coupons.updated" : "coupons.created", category: "COUPON", riskLevel: "MEDIUM", description: `${couponId ? "Updated" : "Created"} coupon ${code}.`, targetType: "COUPON", targetId: saved.id, targetName: code, beforeState: before ? couponSnapshot(before) : undefined, afterState: couponSnapshot(updated), changedFields: [...(couponId ? ["configuration"] : ["created"]), ...(assignmentChanged ? ["assignments"] : [])], request });
    const beforeUsers = new Map(before?.assignments.map(({ user }) => [user.id, user]) ?? []);
    const afterUsers = new Map(updated.assignments.map(({ user }) => [user.id, user]));
    for (const userId of addedManagerIds) {
      const user = afterUsers.get(userId);
      if (!user) continue;
      await appendAdminAuditLog(tx, { actor, request, action: "coupons.manager_assigned", category: "COUPON", riskLevel: "HIGH", description: `Assigned ${user.name} to manage coupon ${code}.`, targetType: "USER", targetId: user.id, targetName: user.name, targetEmail: user.email, beforeState: { couponId: saved.id, couponCode: code, assigned: false }, afterState: { couponId: saved.id, couponCode: code, assigned: true } });
    }
    for (const userId of assignmentChanges.removedUserIds) {
      const user = beforeUsers.get(userId);
      if (!user) continue;
      await appendAdminAuditLog(tx, { actor, request, action: "coupons.manager_unassigned", category: "COUPON", riskLevel: "HIGH", description: `Removed ${user.name} from coupon ${code} management.`, targetType: "USER", targetId: user.id, targetName: user.name, targetEmail: user.email, beforeState: { couponId: saved.id, couponCode: code, assigned: true }, afterState: { couponId: saved.id, couponCode: code, assigned: false } });
    }
    return updated;
  });
}

export async function setAdminCouponState(couponId: string, state: "activate" | "deactivate" | "archive" | "restore", actor: AdminAccessContext, request: Request) {
  return prisma.$transaction(async (tx) => {
    const before = await tx.coupon.findUnique({ where: { id: couponId }, include: couponInclude });
    if (!before) throw new CartServiceError(404, "COUPON_NOT_FOUND", "Coupon not found.");
    if (before.archivedAt && state !== "restore") throw new CartServiceError(409, "COUPON_ARCHIVED", "Restore the coupon before changing its active state.");
    const now = new Date();
    const data = state === "archive" ? { isActive: false, archivedAt: now } : state === "restore" ? { isActive: false, archivedAt: null } : state === "activate" ? { isActive: true } : { isActive: false };
    const updated = await tx.coupon.update({ where: { id: couponId }, data, include: couponInclude });
    const actionName = state === "archive" ? "archived" : state === "restore" ? "restored" : state === "activate" ? "activated" : "deactivated";
    await appendAdminAuditLog(tx, { actor, action: `coupons.${actionName}`, category: "COUPON", riskLevel: state === "archive" ? "HIGH" : "MEDIUM", description: `${actionName[0]!.toUpperCase()}${actionName.slice(1)} coupon ${before.code}.`, targetType: "COUPON", targetId: couponId, targetName: before.code, beforeState: couponSnapshot(before), afterState: couponSnapshot(updated), changedFields: state === "archive" || state === "restore" ? ["isActive", "archivedAt"] : ["isActive"], request });
    return updated;
  });
}

export async function listCouponRedemptions(couponId: string, page: number, pageSize: number) {
  const coupon = await prisma.coupon.findUnique({ where: { id: couponId }, select: { id: true } });
  if (!coupon) throw new CartServiceError(404, "COUPON_NOT_FOUND", "Coupon not found.");
  const [redemptions, total] = await Promise.all([
    prisma.couponRedemption.findMany({ where: { couponId }, select: { id: true, couponCode: true, discountType: true, discountAmount: true, eligibleSubtotal: true, currency: true, redeemedAt: true, order: { select: { id: true, orderNumber: true, status: true, total: true } } }, orderBy: { redeemedAt: "desc" }, skip: (page - 1) * pageSize, take: pageSize }),
    prisma.couponRedemption.count({ where: { couponId } }),
  ]);
  return { redemptions, pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) } };
}

export type CouponQuoteLine = { variantId: string; quantity: number };
export type CouponQuoteResult = {
  valid: boolean; code: string; name?: string; discountType?: "PERCENTAGE" | "FIXED_AMOUNT" | "FREE_SHIPPING";
  discountValue?: number; errorCode?: string; message?: string;
  summary: { currency: string; subtotal: number; eligibleSubtotal: number; discountAmount: number; shippingAmount: number | null; shippingDiscount: number | null; total: number | null };
};

const couponMessages: Record<string, string> = {
  COUPON_NOT_FOUND: "That coupon code was not found.", COUPON_INACTIVE: "This coupon is inactive.", COUPON_NOT_STARTED: "This coupon is not available yet.",
  COUPON_EXPIRED: "This coupon has expired.", COUPON_EXHAUSTED: "This coupon has reached its usage limit.", COUPON_CUSTOMER_LIMIT: "You have reached this coupon's usage limit.",
  COUPON_FIRST_ORDER_ONLY: "This coupon is available for a first order only.", COUPON_GUEST_NOT_ALLOWED: "This coupon is not available for guest checkout.",
  COUPON_CURRENCY_MISMATCH: "This coupon uses a different currency from your cart.", COUPON_MINIMUM_NOT_MET: "Your eligible subtotal does not meet this coupon's minimum.",
  COUPON_NOT_ELIGIBLE: "This coupon does not apply to the products in your cart.", COUPON_EMPTY_CART: "Add an eligible product before applying a coupon.",
};

export async function quoteCoupon(input: { code: string; userId: string | null; guestSessionId: string | null; guestItems?: CouponQuoteLine[] }) {
  const config = getCheckoutConfig(process.env);
  const normalizedCode = normalizeCouponCode(input.code);
  return prisma.$transaction(async (tx) => {
    const lines = input.userId
      ? (await tx.cart.findUnique({ where: { userId: input.userId }, select: { items: { select: { variantId: true, quantity: true } } } }))?.items ?? []
      : input.guestItems ?? [];
    if (!lines.length) throw new CartServiceError(400, "EMPTY_CART", "Add products to your cart before applying a coupon.");
    if (lines.length > 100 || lines.some(({ quantity }) => quantity < 1 || quantity > 100) || lines.reduce((sum, line) => sum + line.quantity, 0) > 1000) throw new CartServiceError(409, "CART_LIMIT_EXCEEDED", "Your cart is above the supported order limits.");
    const variants = await tx.productVariant.findMany({
      where: { id: { in: lines.map(({ variantId }) => variantId) }, isActive: true, product: { status: "PUBLISHED", archivedAt: null } },
      select: { id: true, stockQuantity: true, priceOverride: true, product: { select: { id: true, categoryId: true, price: true, currency: true } } },
    });
    if (variants.length !== lines.length) throw new CartServiceError(409, "CART_VARIANT_UNAVAILABLE", "One or more cart options are no longer available.");
    const byId = new Map(variants.map((variant) => [variant.id, variant]));
    for (const line of lines) {
      const variant = byId.get(line.variantId);
      if (!variant || variant.stockQuantity < line.quantity) throw new CartServiceError(409, "CART_STOCK_CHANGED", "One or more cart quantities exceed current stock.");
    }
    const currencies = new Set(variants.map(({ product }) => product.currency.trim().toUpperCase()));
    if (currencies.size !== 1) throw new CartServiceError(409, "MIXED_CURRENCY", "All items in a cart must use the same currency to apply a coupon.");
    const currency = [...currencies][0];
    if (!currency || !/^[A-Z]{3}$/.test(currency)) throw new CartServiceError(409, "INVALID_CURRENCY", "The cart has an invalid currency configuration.");
    const subtotal = lines.reduce((total, line) => { const v = byId.get(line.variantId)!; return total + Number(v.priceOverride ?? v.product.price) * line.quantity; }, 0);
    const coupon = await tx.coupon.findUnique({ where: { code: normalizedCode }, include: { products: true, categories: true } });
    const startsAt = coupon?.startsAt ?? new Date(0);
    const expiresAt = coupon?.expiresAt ?? new Date(0);
    const includedProductIds = new Set(coupon?.products.filter(({ ruleType }) => ruleType === "INCLUDE").map(({ productId }) => productId) ?? []);
    const excludedProductIds = new Set(coupon?.products.filter(({ ruleType }) => ruleType === "EXCLUDE").map(({ productId }) => productId) ?? []);
    const categoryRecords = coupon?.categories.length ? await tx.productCategory.findMany({ select: { id: true, name: true, slug: true, description: true, parentId: true, archivedAt: true } }) : [];
    const includedCategoryIds = new Set(coupon?.categories.filter(({ ruleType }) => ruleType === "INCLUDE").flatMap(({ categoryId }) => getDescendantCategoryIds(categoryId, categoryRecords)) ?? []);
    const excludedCategoryIds = new Set(coupon?.categories.filter(({ ruleType }) => ruleType === "EXCLUDE").flatMap(({ categoryId }) => getDescendantCategoryIds(categoryId, categoryRecords)) ?? []);
    const eligibleLines = variants.filter(({ product }) => couponProductEligibility({ productId: product.id, categoryId: product.categoryId, includedProductIds, includedCategoryIds, excludedProductIds, excludedCategoryIds }));
    const eligibleSubtotal = lines.reduce((total, line) => { const v = byId.get(line.variantId)!; return eligibleLines.some(({ id }) => id === v.id) ? total + Number(v.priceOverride ?? v.product.price) * line.quantity : total; }, 0);
    const customerUsage = coupon ? input.userId
      ? await tx.couponCustomerUsage.findUnique({ where: { couponId_customerId: { couponId: coupon.id, customerId: input.userId } }, select: { redemptionCount: true } })
      : input.guestSessionId ? await tx.couponCustomerUsage.findUnique({ where: { couponId_guestSessionId: { couponId: coupon.id, guestSessionId: input.guestSessionId } }, select: { redemptionCount: true } }) : null : null;
    const hasPreviousOrder = coupon?.firstOrderOnly ? input.userId
      ? (await tx.order.count({ where: { userId: input.userId } })) > 0
      : input.guestSessionId ? (await tx.order.count({ where: { guestSessionId: input.guestSessionId } })) > 0 : true : false;
    let errorCode = couponValidityError({
      exists: Boolean(coupon), active: coupon?.isActive ?? false, archived: Boolean(coupon?.archivedAt), startsAt, expiresAt, now: new Date(),
      eligibleSubtotal, minimumSubtotal: Number(coupon?.minimumSubtotal ?? 0), usageCount: coupon?.usageCount ?? 0, usageLimit: coupon?.usageLimit ?? null,
      customerUsageCount: customerUsage?.redemptionCount ?? 0, perCustomerUsageLimit: coupon?.perCustomerUsageLimit ?? null, firstOrderOnly: coupon?.firstOrderOnly ?? false,
      hasPreviousOrder, allowGuestCustomers: coupon?.allowGuestCustomers ?? false, isGuest: !input.userId, couponCurrency: coupon?.currency ?? null, orderCurrency: currency,
    });
    if (!errorCode && !eligibleLines.length) errorCode = "COUPON_NOT_ELIGIBLE";
    if (!errorCode && coupon && requiresConfiguredShipping(coupon.discountType) && !config) throw new CartServiceError(503, "SHIPPING_NOT_CONFIGURED", "Shipping must be configured before a free-shipping coupon can be calculated.");
    const shippingConfigured = config ? Number(config.shippingAmount) : null;
    const discount = coupon && !errorCode ? calculateCouponDiscount({ type: coupon.discountType, value: Number(coupon.discountValue), eligibleSubtotal, maximumDiscountAmount: coupon.maximumDiscountAmount === null ? null : Number(coupon.maximumDiscountAmount), shippingAmount: shippingConfigured ?? 0 }) : { discountAmount: 0, shippingAmount: shippingConfigured ?? 0, productDiscountAmount: 0 };
    const total = calculateCouponOrderTotal({ subtotal, productDiscountAmount: discount.productDiscountAmount, shippingAmount: shippingConfigured === null ? null : discount.shippingAmount });
    return {
      valid: !errorCode, code: normalizedCode, ...(coupon ? { name: coupon.name, discountType: coupon.discountType, discountValue: Number(coupon.discountValue) } : {}),
      ...(errorCode ? { errorCode, message: couponMessages[errorCode] ?? "This coupon cannot be applied to your cart." } : {}),
      summary: { currency, subtotal, eligibleSubtotal, discountAmount: discount.discountAmount, shippingAmount: shippingConfigured === null ? null : discount.shippingAmount, shippingDiscount: shippingConfigured === null ? null : shippingConfigured - discount.shippingAmount, total },
    } satisfies CouponQuoteResult;
  }, { isolationLevel: "RepeatableRead", maxWait: 5000, timeout: 10000 });
}

export async function redeemCouponInTransaction(tx: Prisma.TransactionClient, input: {
  code: string; userId: string | null; guestSessionId: string | null; currency: string; shippingAmount: Prisma.Decimal;
  lines: { productId: string; categoryId: string; quantity: number; unitPrice: Prisma.Decimal }[];
}) {
  if (!hasExactlyOneCouponRedeemer({ customerId: input.userId, guestSessionId: input.guestSessionId })) {
    throw new CartServiceError(400, "COUPON_REDEMPTION_IDENTITY_INVALID", "A coupon redemption must belong to exactly one signed-in customer or guest checkout session.");
  }
  const code = normalizeCouponCode(input.code);
  const coupon = await tx.coupon.findUnique({ where: { code }, include: { products: true, categories: true } });
  if (!coupon) throw new CartServiceError(400, "COUPON_NOT_FOUND", couponMessages.COUPON_NOT_FOUND!);
  const categoryRecords = coupon.categories.length ? await tx.productCategory.findMany({ select: { id: true, name: true, slug: true, description: true, parentId: true, archivedAt: true } }) : [];
  const includedProductIds = new Set(coupon.products.filter(({ ruleType }) => ruleType === "INCLUDE").map(({ productId }) => productId));
  const excludedProductIds = new Set(coupon.products.filter(({ ruleType }) => ruleType === "EXCLUDE").map(({ productId }) => productId));
  const includedCategoryIds = new Set(coupon.categories.filter(({ ruleType }) => ruleType === "INCLUDE").flatMap(({ categoryId }) => getDescendantCategoryIds(categoryId, categoryRecords)));
  const excludedCategoryIds = new Set(coupon.categories.filter(({ ruleType }) => ruleType === "EXCLUDE").flatMap(({ categoryId }) => getDescendantCategoryIds(categoryId, categoryRecords)));
  const eligibleLines = input.lines.filter((line) => couponProductEligibility({ productId: line.productId, categoryId: line.categoryId, includedProductIds, includedCategoryIds, excludedProductIds, excludedCategoryIds }));
  const eligibleSubtotal = eligibleLines.reduce((sum, line) => sum.add(line.unitPrice.mul(line.quantity)), new Prisma.Decimal(0)).toDecimalPlaces(2);
  const existingUsage = input.userId
    ? await tx.couponCustomerUsage.findUnique({ where: { couponId_customerId: { couponId: coupon.id, customerId: input.userId } }, select: { id: true, redemptionCount: true } })
    : input.guestSessionId ? await tx.couponCustomerUsage.findUnique({ where: { couponId_guestSessionId: { couponId: coupon.id, guestSessionId: input.guestSessionId } }, select: { id: true, redemptionCount: true } }) : null;
  const hasPreviousOrder = coupon.firstOrderOnly ? input.userId
    ? (await tx.order.count({ where: { userId: input.userId } })) > 0
    : input.guestSessionId ? (await tx.order.count({ where: { guestSessionId: input.guestSessionId } })) > 0 : true : false;
  const errorCode = couponValidityError({
    exists: true, active: coupon.isActive, archived: Boolean(coupon.archivedAt), startsAt: coupon.startsAt, expiresAt: coupon.expiresAt, now: new Date(),
    eligibleSubtotal: eligibleSubtotal.toNumber(), minimumSubtotal: coupon.minimumSubtotal.toNumber(), usageCount: coupon.usageCount, usageLimit: coupon.usageLimit,
    customerUsageCount: existingUsage?.redemptionCount ?? 0, perCustomerUsageLimit: coupon.perCustomerUsageLimit, firstOrderOnly: coupon.firstOrderOnly,
    hasPreviousOrder, allowGuestCustomers: coupon.allowGuestCustomers, isGuest: !input.userId, couponCurrency: coupon.currency, orderCurrency: input.currency,
  }) ?? (eligibleLines.length ? null : "COUPON_NOT_ELIGIBLE");
  if (errorCode) throw new CartServiceError(400, errorCode, couponMessages[errorCode] ?? "This coupon cannot be applied to your order.");

  const shippingConfigured = input.shippingAmount.toNumber();
  const discount = calculateCouponDiscount({ type: coupon.discountType, value: coupon.discountValue.toNumber(), eligibleSubtotal: eligibleSubtotal.toNumber(), maximumDiscountAmount: coupon.maximumDiscountAmount?.toNumber() ?? null, shippingAmount: shippingConfigured });
  const now = new Date();
  const usageUpdate = await tx.coupon.updateMany({
    where: { id: coupon.id, isActive: true, archivedAt: null, startsAt: { lte: now }, expiresAt: { gt: now }, ...(coupon.usageLimit === null ? {} : { usageCount: { lt: coupon.usageLimit } }) },
    data: { usageCount: { increment: 1 } },
  });
  if (usageUpdate.count !== 1) throw new CartServiceError(409, "COUPON_EXHAUSTED", couponMessages.COUPON_EXHAUSTED!);

  if (existingUsage) {
    const where = { id: existingUsage.id, ...(coupon.perCustomerUsageLimit === null ? {} : { redemptionCount: { lt: coupon.perCustomerUsageLimit } }) };
    const updated = await tx.couponCustomerUsage.updateMany({ where, data: { redemptionCount: { increment: 1 } } });
    if (updated.count !== 1) throw new CartServiceError(409, "COUPON_CUSTOMER_LIMIT", couponMessages.COUPON_CUSTOMER_LIMIT!);
  } else {
    await tx.couponCustomerUsage.create({ data: { couponId: coupon.id, customerId: input.userId, guestSessionId: input.userId ? null : input.guestSessionId, redemptionCount: 1 } });
  }
  return { coupon, code, eligibleSubtotal, discountAmount: new Prisma.Decimal(discount.discountAmount), productDiscountAmount: new Prisma.Decimal(discount.productDiscountAmount), shippingAmount: new Prisma.Decimal(discount.shippingAmount), discountType: coupon.discountType };
}

