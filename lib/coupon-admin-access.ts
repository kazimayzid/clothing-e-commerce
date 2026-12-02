import "server-only";

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdminApiPermission } from "@/lib/admin-access";
import { getEligibleCouponManagerIds, hasExplicitCouponReadPermission } from "@/lib/coupon-assignment";
import { couponSchemaUnavailableResponse, isCouponSchemaError } from "@/lib/coupon-api-error";

export async function requireCouponAdminPermission(permission: "coupons:read" | "coupons:manage", couponId?: string) {
  try {
    const access = await requireAdminApiPermission(permission);
    if ("response" in access) return access;

    const { context } = access;
    if (context.isProtectedSuperAdmin) return access;
    if (!context.isSuperAdmin && permission === "coupons:manage") {
      return { response: NextResponse.json({ error: "Coupon management is limited to the Protected Super Admin and explicitly assigned Super Admins." }, { status: 403 }) } as const;
    }
    if (!context.isSuperAdmin) return access;

    const eligibleManagerIds = await getEligibleCouponManagerIds();
    if (permission === "coupons:manage" && !eligibleManagerIds.has(context.userId)) return { response: NextResponse.json({ error: "The Protected Super Admin has not granted you coupon-management access." }, { status: 403 }) } as const;
    if (permission === "coupons:read" && !eligibleManagerIds.has(context.userId) && !(await hasExplicitCouponReadPermission(context.userId))) return { response: NextResponse.json({ error: "You do not have coupon read permission." }, { status: 403 }) } as const;

    if (permission === "coupons:manage" && couponId) {
      const assignment = await prisma.couponAssignment.findUnique({ where: { couponId_userId: { couponId, userId: context.userId } }, select: { userId: true } });
      if (!assignment) return { response: NextResponse.json({ error: "You are not assigned to manage this coupon." }, { status: 403 }) } as const;
    }

    return access;
  } catch (error) {
    if (isCouponSchemaError(error)) return { response: couponSchemaUnavailableResponse() } as const;
    throw error;
  }
}
