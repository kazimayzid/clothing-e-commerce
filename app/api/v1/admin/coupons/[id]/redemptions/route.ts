import { NextResponse } from "next/server";
import { requireCouponAdminPermission } from "@/lib/coupon-admin-access";
import { CartServiceError } from "@/lib/customer-cart";
import { listCouponRedemptions } from "@/lib/coupon-service";
import { z } from "zod";

const pageSchema = z.object({ page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(20) });
type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: Context) {
  const { id } = await context.params;
  const authorization = await requireCouponAdminPermission("coupons:read", id);
  if ("response" in authorization) return authorization.response;
  const params = pageSchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!params.success) return NextResponse.json({ error: "Pagination is invalid." }, { status: 400 });
  try {
    const result = await listCouponRedemptions(id, params.data.page, params.data.pageSize);
    return NextResponse.json({ redemptions: result.redemptions.map((redemption) => ({ ...redemption, discountAmount: redemption.discountAmount.toNumber(), eligibleSubtotal: redemption.eligibleSubtotal.toNumber(), order: { ...redemption.order, total: redemption.order.total.toNumber() } })), pagination: result.pagination }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof CartServiceError) return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    console.error("Coupon redemption history failed", error);
    return NextResponse.json({ error: "Could not load redemption history." }, { status: 500 });
  }
}
