import { NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { requireCouponAdminPermission } from "@/lib/coupon-admin-access";
import { CartServiceError } from "@/lib/customer-cart";
import { saveAdminCoupon } from "@/lib/coupon-service";
import { couponConfigSchema } from "@/lib/coupon-validation";
import { couponSchemaUnavailableResponse, isCouponSchemaError } from "@/lib/coupon-api-error";

const headers = { "Cache-Control": "private, no-store" };
type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: Context) {
  const authorization = await requireCouponAdminPermission("coupons:read");
  if ("response" in authorization) return authorization.response;
  const { id } = await context.params;
  try {
    const coupon = await prisma.coupon.findUnique({ where: { id }, include: { products: true, categories: true, assignments: { include: { user: { select: { id: true, name: true, email: true, isProtectedSuperAdmin: true } } } }, _count: { select: { redemptions: true } } } });
    if (!coupon) return NextResponse.json({ error: "Coupon not found." }, { status: 404, headers });
    return NextResponse.json({ coupon: { ...coupon, discountValue: coupon.discountValue.toNumber(), minimumSubtotal: coupon.minimumSubtotal.toNumber(), maximumDiscountAmount: coupon.maximumDiscountAmount?.toNumber() ?? null, assignedSuperAdmins: coupon.assignments.map(({ user }) => ({ id: user.id, name: user.name, email: user.email, isProtectedSuperAdmin: user.isProtectedSuperAdmin })), redemptionsCount: coupon._count.redemptions } }, { headers });
  } catch (error) {
    console.error("Coupon detail failed", error);
    if (isCouponSchemaError(error)) return couponSchemaUnavailableResponse();
    return NextResponse.json({ error: "Could not load coupon details.", code: "COUPON_DETAIL_FAILED" }, { status: 500, headers });
  }
}

export async function PATCH(request: Request, context: Context) {
  const authorization = await requireCouponAdminPermission("coupons:manage", (await context.params).id);
  if ("response" in authorization) return authorization.response;
  const { id } = await context.params;
  const parsed = couponConfigSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Coupon details are invalid.", fields: parsed.error.flatten().fieldErrors }, { status: 400, headers });
  try {
    const coupon = await saveAdminCoupon(parsed.data, authorization.context, request, id);
    return NextResponse.json({ coupon: { id: coupon.id, code: coupon.code } }, { headers });
  } catch (error) {
    if (error instanceof CartServiceError) return NextResponse.json({ error: error.message, code: error.code }, { status: error.status, headers });
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return NextResponse.json({ error: "A coupon with this code already exists.", code: "COUPON_CODE_EXISTS" }, { status: 409, headers });
    console.error("Coupon update failed", error);
    if (isCouponSchemaError(error)) return couponSchemaUnavailableResponse();
    return NextResponse.json({ error: "Could not update this coupon." }, { status: 500, headers });
  }
}
