import { mergeWishlistSchema } from "@/lib/wishlist-validation";
import { mergeCustomerWishlist } from "@/lib/customer-wishlist";
import { cartJson, requireCustomerCartAccess, withCartApiErrors } from "@/lib/cart-api";

export const POST = withCartApiErrors(async (request: Request) => {
  const access = await requireCustomerCartAccess(request);
  if (!access.ok) return access.response;
  const parsed = mergeWishlistSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return cartJson({ error: "Wishlist data is invalid.", code: "INVALID_WISHLIST" }, 400);
  return cartJson(await mergeCustomerWishlist(access.userId, parsed.data.productIds));
});
