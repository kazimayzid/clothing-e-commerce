import { NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma/client";
import { requireCouponAdminPermission } from "@/lib/coupon-admin-access";
import { CartServiceError } from "@/lib/customer-cart";
import { listAdminCoupons, saveAdminCoupon } from "@/lib/coupon-service";
import { couponConfigSchema } from "@/lib/coupon-validation";
import { couponSchemaUnavailableResponse, isCouponSchemaError } from "@/lib/coupon-api-error";

const headers = { "Cache-Control": "private, no-store" };
const listSchema = (search: URLSearchParams) => ({
  page: Number(search.get("page") ?? 1), pageSize: Number(search.get("pageSize") ?? 20), q: search.get("q") ?? undefined,
  status: search.get("status") ?? "ALL", discountType: search.get("discountType") ?? undefined,
});

export async function GET(request: Request) {
  const authorization = await requireCouponAdminPermission("coupons:read");
  if ("response" in authorization) return authorization.response;
  const search = new URL(request.url).searchParams;
  const params = listSchema(search);
  if (!Number.isInteger(params.page) || params.page < 1 || !Number.isInteger(params.pageSize) || params.pageSize < 1 || params.pageSize > 100 || !["ALL", "ACTIVE", "INACTIVE", "ARCHIVED"].includes(params.status) || (params.discountType && !["PERCENTAGE", "FIXED_AMOUNT", "FREE_SHIPPING"].includes(params.discountType))) {
    return NextResponse.json({ error: "Coupon filters are invalid." }, { status: 400, headers });
  }
  try {
    const result = await listAdminCoupons({ ...params, status: params.status as "ALL" | "ACTIVE" | "INACTIVE" | "ARCHIVED", discountType: params.discountType as "PERCENTAGE" | "FIXED_AMOUNT" | "FREE_SHIPPING" | undefined });
    return NextResponse.json({ coupons: result.coupons.map((coupon) => ({ ...coupon, discountValue: coupon.discountValue.toNumber(), minimumSubtotal: coupon.minimumSubtotal.toNumber(), maximumDiscountAmount: coupon.maximumDiscountAmount?.toNumber() ?? null, products: coupon.products.map(({ productId, ruleType }) => ({ productId, ruleType })), categories: coupon.categories.map(({ categoryId, ruleType }) => ({ categoryId, ruleType })), assignedSuperAdmins: coupon.assignments.map(({ user }) => ({ id: user.id, name: user.name, email: user.email, isProtectedSuperAdmin: user.isProtectedSuperAdmin })), redemptionsCount: coupon._count.redemptions })), pagination: result.pagination }, { headers });
  } catch (error) {
    console.error("Coupon list failed", error);
    if (isCouponSchemaError(error)) return couponSchemaUnavailableResponse();
    return NextResponse.json({ error: "Could not load coupons.", code: "COUPON_LIST_FAILED" }, { status: 500, headers });
  }
}

export async function POST(request: Request) {
  const authorization = await requireCouponAdminPermission("coupons:manage");
  if ("response" in authorization) return authorization.response;
  const parsed = couponConfigSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Coupon details are invalid.", fields: parsed.error.flatten().fieldErrors }, { status: 400, headers });
  try {
    const coupon = await saveAdminCoupon(parsed.data, authorization.context, request);
    return NextResponse.json({ coupon: { id: coupon.id, code: coupon.code } }, { status: 201, headers });
  } catch (error) {
    if (error instanceof CartServiceError) return NextResponse.json({ error: error.message, code: error.code }, { status: error.status, headers });
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return NextResponse.json({ error: "A coupon with this code already exists.", code: "COUPON_CODE_EXISTS" }, { status: 409, headers });
    console.error("Coupon creation failed", error);
    if (isCouponSchemaError(error)) return couponSchemaUnavailableResponse();
    return NextResponse.json({ error: "Could not create this coupon." }, { status: 500, headers });
  }
}
