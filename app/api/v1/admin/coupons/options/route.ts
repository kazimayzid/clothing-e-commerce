import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireCouponAdminPermission } from "@/lib/coupon-admin-access";
import { listCouponManagerOptions } from "@/lib/coupon-assignment";
import { isActiveCategoryPath } from "@/lib/category-tree";
import { couponSchemaUnavailableResponse, isCouponSchemaError } from "@/lib/coupon-api-error";

export async function GET(request: Request) {
  const couponId = new URL(request.url).searchParams.get("couponId") ?? undefined;
  const authorization = await requireCouponAdminPermission("coupons:manage", couponId);
  if ("response" in authorization) return authorization.response;
  try {
    const [products, categories, superAdmins] = await Promise.all([
      prisma.product.findMany({ where: { status: "PUBLISHED", archivedAt: null }, select: { id: true, title: true }, orderBy: { title: "asc" }, take: 500 }),
      prisma.productCategory.findMany({ select: { id: true, name: true, slug: true, description: true, parentId: true, archivedAt: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
      listCouponManagerOptions(couponId),
    ]);
    return NextResponse.json({ products, categories: categories.filter(({ id }) => isActiveCategoryPath(id, categories)).map(({ id, name }) => ({ id, name })), superAdmins }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("Coupon options failed", error);
    if (isCouponSchemaError(error)) return couponSchemaUnavailableResponse();
    return NextResponse.json({ error: "Could not load coupon options.", code: "COUPON_OPTIONS_FAILED" }, { status: 500, headers: { "Cache-Control": "private, no-store" } });
  }
}
