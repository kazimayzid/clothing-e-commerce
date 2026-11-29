import { NextResponse } from "next/server";
import { addWishlistItemSchema } from "@/lib/wishlist-validation";
import { addCustomerWishlistItem, clearCustomerWishlist, getCustomerWishlist } from "@/lib/customer-wishlist";
import { cartJson, requireCustomerCartAccess, withCartApiErrors } from "@/lib/cart-api";

export const GET = withCartApiErrors(async (request: Request) => {
  const access = await requireCustomerCartAccess(request);
  if (!access.ok) return access.response;
  return cartJson({ wishlist: await getCustomerWishlist(access.userId) });
});

export const POST = withCartApiErrors(async (request: Request) => {
  const access = await requireCustomerCartAccess(request);
  if (!access.ok) return access.response;
  const parsed = addWishlistItemSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return cartJson({ error: "Product is invalid.", code: "INVALID_PRODUCT" }, 400);
  return cartJson({ wishlist: await addCustomerWishlistItem(access.userId, parsed.data.productId) }, 201);
});

export const DELETE = withCartApiErrors(async (request: Request) => {
  const access = await requireCustomerCartAccess(request);
  if (!access.ok) return access.response;
  return cartJson({ wishlist: await clearCustomerWishlist(access.userId) });
});

export const OPTIONS = () => NextResponse.json({}, { headers: { "Cache-Control": "private, no-store" } });
