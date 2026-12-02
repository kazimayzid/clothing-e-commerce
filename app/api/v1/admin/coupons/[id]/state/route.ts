import { NextResponse } from "next/server";
import { requireCouponAdminPermission } from "@/lib/coupon-admin-access";
import { CartServiceError } from "@/lib/customer-cart";
import { setAdminCouponState } from "@/lib/coupon-service";
import { z } from "zod";
import { couponSchemaUnavailableResponse, isCouponSchemaError } from "@/lib/coupon-api-error";

const stateSchema = z.object({ state: z.enum(["activate", "deactivate", "archive", "restore"]) }).strict();
type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: Context) {
  const { id } = await context.params;
  const authorization = await requireCouponAdminPermission("coupons:manage", id);
  if ("response" in authorization) return authorization.response;
  const parsed = stateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Coupon state is invalid." }, { status: 400 });
  try {
    const coupon = await setAdminCouponState(id, parsed.data.state, authorization.context, request);
    return NextResponse.json({ coupon: { id: coupon.id, code: coupon.code, isActive: coupon.isActive, archivedAt: coupon.archivedAt } }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof CartServiceError) return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    console.error("Coupon state update failed", error);
    if (isCouponSchemaError(error)) return couponSchemaUnavailableResponse();
    return NextResponse.json({ error: "Could not update coupon state." }, { status: 500 });
  }
}
