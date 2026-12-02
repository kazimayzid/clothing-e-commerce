import { NextResponse } from "next/server";

export function isCouponSchemaError(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error
    && (error.code === "P2021" || error.code === "P2022");
}

export function couponSchemaUnavailableResponse() {
  return NextResponse.json({
    error: "Coupon storage is incomplete in this environment. Verify the coupon migrations before retrying.",
    code: "COUPON_SCHEMA_UNAVAILABLE",
  }, { status: 503, headers: { "Cache-Control": "private, no-store" } });
}
