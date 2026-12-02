import assert from "node:assert/strict";
import test from "node:test";
import type { z } from "zod";
import { ADMIN_PERMISSION_CATALOG } from "../lib/admin-permission-catalog";
import { canManageAssignedCoupon, getCouponAssignmentChanges, isEligibleCouponManager } from "../lib/coupon-assignment-policy";
import { calculateCouponDiscount, calculateCouponOrderTotal, couponProductEligibility, couponValidityError, normalizeCouponCode, requiresConfiguredShipping } from "../lib/coupon-policy";
import { couponConfigSchema, couponQuoteRequestSchema } from "../lib/coupon-validation";
import { canChangeCouponManagerMembership, canPromoteCouponManagerToSuperAdmin } from "../lib/coupon-assignment-policy";
import { hasExactlyOneCouponRedeemer } from "../lib/coupon-redemption-policy";
import { isCouponSchemaError } from "../lib/coupon-api-error";

const baseConfig: z.input<typeof couponConfigSchema> = {
  code: " spring-10 ", name: "Spring offer", discountType: "PERCENTAGE" as const, discountValue: "10", currency: null,
  minimumSubtotal: "0", maximumDiscountAmount: null, startsAt: "2026-11-01T00:00:00.000Z", expiresAt: "2027-01-01T00:00:00.000Z",
  usageLimit: null, perCustomerUsageLimit: null, firstOrderOnly: false, allowGuestCustomers: true, isActive: true,
  includedProductIds: [], excludedProductIds: [], includedCategoryIds: [], excludedCategoryIds: [], assignedSuperAdminIds: ["primary-admin"],
};

test("percentage discounts round to cents and respect an optional currency-bound cap", () => {
  assert.deepEqual(calculateCouponDiscount({ type: "PERCENTAGE", value: 10, eligibleSubtotal: 200, shippingAmount: 12 }), { discountAmount: 20, shippingAmount: 12, productDiscountAmount: 20 });
  assert.deepEqual(calculateCouponDiscount({ type: "PERCENTAGE", value: 25, eligibleSubtotal: 400, maximumDiscountAmount: 50, shippingAmount: 0 }), { discountAmount: 50, shippingAmount: 0, productDiscountAmount: 50 });
  assert.equal(calculateCouponDiscount({ type: "PERCENTAGE", value: 12.5, eligibleSubtotal: 10.01, shippingAmount: 0 }).discountAmount, 1.25);
});

test("fixed discounts never exceed eligible subtotal and free shipping cannot create a negative charge", () => {
  assert.equal(calculateCouponDiscount({ type: "FIXED_AMOUNT", value: 200, eligibleSubtotal: 35.5, shippingAmount: 7 }).discountAmount, 35.5);
  assert.deepEqual(calculateCouponDiscount({ type: "FREE_SHIPPING", value: 0, eligibleSubtotal: 2, shippingAmount: 0 }), { discountAmount: 0, shippingAmount: 0, productDiscountAmount: 0 });
  assert.deepEqual(calculateCouponDiscount({ type: "FREE_SHIPPING", value: 0, eligibleSubtotal: 2, shippingAmount: 15 }), { discountAmount: 15, shippingAmount: 0, productDiscountAmount: 0 });
});

test("coupon order totals exclude tax, keep merchandise discounts off shipping, and fail closed without shipping data", () => {
  const percentage = calculateCouponDiscount({ type: "PERCENTAGE", value: 10, eligibleSubtotal: 50, shippingAmount: 8 });
  assert.equal(percentage.productDiscountAmount, 5);
  assert.equal(percentage.shippingAmount, 8);
  assert.equal(calculateCouponOrderTotal({ subtotal: 100, productDiscountAmount: 10, shippingAmount: 8 }), 98);
  assert.equal(calculateCouponOrderTotal({ subtotal: 100, productDiscountAmount: 10, shippingAmount: null }), null);
  assert.equal(requiresConfiguredShipping("PERCENTAGE"), false);
  assert.equal(requiresConfiguredShipping("FIXED_AMOUNT"), false);
  assert.equal(requiresConfiguredShipping("FREE_SHIPPING"), true);
  const freeShipping = calculateCouponDiscount({ type: "FREE_SHIPPING", value: 0, eligibleSubtotal: 100, shippingAmount: 8 });
  assert.equal(freeShipping.discountAmount, 8);
  assert.equal(freeShipping.productDiscountAmount, 0);
  assert.equal(freeShipping.shippingAmount, 0);
  assert.equal(calculateCouponOrderTotal({ subtotal: 100, productDiscountAmount: 0, shippingAmount: freeShipping.shippingAmount }), 100);
});

test("coupon assignment rejects new unauthorized IDs while retaining existing assignments until explicitly removed", () => {
  const changes = getCouponAssignmentChanges({
    requestedUserIds: ["protected", "revoked-but-assigned", "unauthorized-new"],
    eligibleUserIds: new Set(["protected"]),
    existingUserIds: new Set(["revoked-but-assigned", "removed"]),
  });
  assert.deepEqual(changes.unauthorizedUserIds, ["unauthorized-new"]);
  assert.deepEqual(changes.addedUserIds, ["protected"]);
  assert.deepEqual(changes.removedUserIds, ["removed"]);
});

test("coupon product and category targeting gives exclusions priority and supports include lists", () => {
  const common = { productId: "p1", categoryId: "c1", includedProductIds: new Set(["p1"]), includedCategoryIds: new Set<string>(), excludedProductIds: new Set<string>(), excludedCategoryIds: new Set<string>() };
  assert.equal(couponProductEligibility(common), true);
  assert.equal(couponProductEligibility({ ...common, productId: "p2" }), false);
  assert.equal(couponProductEligibility({ ...common, excludedCategoryIds: new Set(["c1"]) }), false);
  assert.equal(couponProductEligibility({ ...common, includedProductIds: new Set(), includedCategoryIds: new Set() }), true);
});

test("coupon validity distinguishes unknown, inactive, future, expired, limits, first order, guest, currency, and minimum failures", () => {
  const now = new Date("2026-12-01T00:00:00.000Z");
  const base = { exists: true, active: true, archived: false, startsAt: new Date("2026-11-01T00:00:00.000Z"), expiresAt: new Date("2027-01-01T00:00:00.000Z"), now, eligibleSubtotal: 100, minimumSubtotal: 0, usageCount: 0, usageLimit: null, customerUsageCount: 0, perCustomerUsageLimit: null, firstOrderOnly: false, hasPreviousOrder: false, allowGuestCustomers: true, isGuest: false, couponCurrency: null, orderCurrency: "GBP" };
  const result = (changes: Partial<Parameters<typeof couponValidityError>[0]>) => couponValidityError({ ...base, ...changes });
  assert.equal(result({ exists: false }), "COUPON_NOT_FOUND");
  assert.equal(result({ active: false }), "COUPON_INACTIVE");
  assert.equal(result({ startsAt: new Date("2026-12-02T00:00:00.000Z") }), "COUPON_NOT_STARTED");
  assert.equal(result({ expiresAt: now }), "COUPON_EXPIRED");
  assert.equal(result({ usageCount: 3, usageLimit: 3 }), "COUPON_EXHAUSTED");
  assert.equal(result({ customerUsageCount: 2, perCustomerUsageLimit: 2 }), "COUPON_CUSTOMER_LIMIT");
  assert.equal(result({ firstOrderOnly: true, hasPreviousOrder: true }), "COUPON_FIRST_ORDER_ONLY");
  assert.equal(result({ isGuest: true, allowGuestCustomers: false }), "COUPON_GUEST_NOT_ALLOWED");
  assert.equal(result({ couponCurrency: "USD" }), "COUPON_CURRENCY_MISMATCH");
  assert.equal(result({ minimumSubtotal: 101 }), "COUPON_MINIMUM_NOT_MET");
  assert.equal(result({}), null);
});

test("coupon configuration validates currency, value, code normalization, time window, and target conflicts", () => {
  const parsed = couponConfigSchema.safeParse(baseConfig);
  assert.equal(parsed.success, true);
  if (parsed.success) assert.equal(parsed.data.code, "SPRING-10");
  assert.equal(couponConfigSchema.safeParse({ ...baseConfig, discountType: "FIXED_AMOUNT", discountValue: "5" }).success, false);
  assert.equal(couponConfigSchema.safeParse({ ...baseConfig, discountType: "FIXED_AMOUNT", discountValue: "5", currency: "GBP", maximumDiscountAmount: "2" }).success, false);
  assert.equal(couponConfigSchema.safeParse({ ...baseConfig, maximumDiscountAmount: "20" }).success, false);
  assert.equal(couponConfigSchema.safeParse({ ...baseConfig, discountValue: "101" }).success, false);
  assert.equal(couponConfigSchema.safeParse({ ...baseConfig, discountType: "FREE_SHIPPING", discountValue: "1" }).success, false);
  assert.equal(couponConfigSchema.safeParse({ ...baseConfig, discountType: "FREE_SHIPPING", discountValue: undefined }).success, true);
  assert.equal(couponConfigSchema.safeParse({ ...baseConfig, expiresAt: "2026-10-01T00:00:00.000Z" }).success, false);
  assert.equal(couponConfigSchema.safeParse({ ...baseConfig, includedProductIds: ["product-a"], excludedProductIds: ["product-a"] }).success, false);
  assert.equal(couponConfigSchema.safeParse({ ...baseConfig, discountType: "FIXED_AMOUNT", discountValue: "5", currency: "GBP" }).success, true);
  assert.equal(couponConfigSchema.safeParse({ ...baseConfig, maximumDiscountAmount: "25", currency: "GBP" }).success, true);
});

test("coupon quote request accepts only code and bounded variant quantities", () => {
  const variantId = "4b2c913c-42b8-4fd1-8f4e-f8592b47de2f";
  assert.equal(couponQuoteRequestSchema.safeParse({ code: "SAVE10", items: [{ variantId, quantity: 2 }] }).success, true);
  assert.equal(couponQuoteRequestSchema.safeParse({ code: "SAVE10", subtotal: 1, discountAmount: 1 }).success, false);
  assert.equal(couponQuoteRequestSchema.safeParse({ code: "SAVE10", items: [{ variantId, quantity: 101 }] }).success, false);
  assert.equal(normalizeCouponCode("  save10 "), "SAVE10");
});

test("coupon read and manage permissions are separate catalog entries", () => {
  assert.deepEqual(
    ADMIN_PERMISSION_CATALOG.filter(({ resource }) => resource === "coupons").map(({ action }) => action).sort(),
    ["manage", "read"],
  );
});

test("only the Protected Super Admin or explicitly enabled Super Admins qualify for coupon assignment", () => {
  assert.equal(isEligibleCouponManager({ isActive: true, isProtectedSuperAdmin: true, isSuperAdmin: true, hasExplicitManagePermission: false, permissionGrantWasMadeByProtectedSuperAdmin: false }), true);
  assert.equal(isEligibleCouponManager({ isActive: true, isProtectedSuperAdmin: false, isSuperAdmin: true, hasExplicitManagePermission: true, permissionGrantWasMadeByProtectedSuperAdmin: true }), true);
  assert.equal(isEligibleCouponManager({ isActive: true, isProtectedSuperAdmin: false, isSuperAdmin: true, hasExplicitManagePermission: true, permissionGrantWasMadeByProtectedSuperAdmin: false }), false);
  assert.equal(isEligibleCouponManager({ isActive: true, isProtectedSuperAdmin: false, isSuperAdmin: true, hasExplicitManagePermission: false, permissionGrantWasMadeByProtectedSuperAdmin: true }), false);
  assert.equal(isEligibleCouponManager({ isActive: true, isProtectedSuperAdmin: false, isSuperAdmin: false, hasExplicitManagePermission: true, permissionGrantWasMadeByProtectedSuperAdmin: true }), false);
});

test("a non-protected Super Admin needs both current RBAC permission and coupon assignment", () => {
  assert.equal(canManageAssignedCoupon({ isProtectedSuperAdmin: true, isSuperAdmin: true, hasCurrentManagePermission: false, isAssignedToCoupon: false }), true);
  assert.equal(canManageAssignedCoupon({ isProtectedSuperAdmin: false, isSuperAdmin: true, hasCurrentManagePermission: true, isAssignedToCoupon: true }), true);
  assert.equal(canManageAssignedCoupon({ isProtectedSuperAdmin: false, isSuperAdmin: true, hasCurrentManagePermission: false, isAssignedToCoupon: true }), false);
  assert.equal(canManageAssignedCoupon({ isProtectedSuperAdmin: false, isSuperAdmin: true, hasCurrentManagePermission: true, isAssignedToCoupon: false }), false);
  assert.equal(canManageAssignedCoupon({ isProtectedSuperAdmin: false, isSuperAdmin: false, hasCurrentManagePermission: true, isAssignedToCoupon: true }), false);
});

test("only the Protected Super Admin can add another Super Admin to a coupon-manager role", () => {
  assert.equal(canChangeCouponManagerMembership({ actorIsProtectedSuperAdmin: false, targetIsSuperAdmin: true, roleGrantsCouponManage: true, alreadyAssigned: false }), false);
  assert.equal(canChangeCouponManagerMembership({ actorIsProtectedSuperAdmin: true, targetIsSuperAdmin: true, roleGrantsCouponManage: true, alreadyAssigned: false }), true);
  assert.equal(canChangeCouponManagerMembership({ actorIsProtectedSuperAdmin: false, targetIsSuperAdmin: true, roleGrantsCouponManage: false, alreadyAssigned: false }), true);
  assert.equal(canChangeCouponManagerMembership({ actorIsProtectedSuperAdmin: false, targetIsSuperAdmin: true, roleGrantsCouponManage: true, alreadyAssigned: true }), true);
  assert.equal(canChangeCouponManagerMembership({ actorIsProtectedSuperAdmin: false, targetIsSuperAdmin: false, roleGrantsCouponManage: true, alreadyAssigned: false }), true);
});

test("only the Protected Super Admin can promote an account already holding coupons:manage", () => {
  assert.equal(canPromoteCouponManagerToSuperAdmin({ actorIsProtectedSuperAdmin: false, targetHasCouponManageRole: true }), false);
  assert.equal(canPromoteCouponManagerToSuperAdmin({ actorIsProtectedSuperAdmin: true, targetHasCouponManageRole: true }), true);
  assert.equal(canPromoteCouponManagerToSuperAdmin({ actorIsProtectedSuperAdmin: false, targetHasCouponManageRole: false }), true);
});

test("coupon redemption identity requires exactly one customer or guest session", () => {
  assert.equal(hasExactlyOneCouponRedeemer({ customerId: null, guestSessionId: null }), false);
  assert.equal(hasExactlyOneCouponRedeemer({ customerId: "customer-1", guestSessionId: "guest-1" }), false);
  assert.equal(hasExactlyOneCouponRedeemer({ customerId: "customer-1", guestSessionId: null }), true);
  assert.equal(hasExactlyOneCouponRedeemer({ customerId: null, guestSessionId: "guest-1" }), true);
});

test("coupon routes recognize missing table and column Prisma errors for actionable responses", () => {
  assert.equal(isCouponSchemaError({ code: "P2021" }), true);
  assert.equal(isCouponSchemaError({ code: "P2022" }), true);
  assert.equal(isCouponSchemaError({ code: "P2002" }), false);
  assert.equal(isCouponSchemaError(new Error("database unavailable")), false);
});
