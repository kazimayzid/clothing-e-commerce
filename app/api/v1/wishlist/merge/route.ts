import { mergeWishlistSchema } from "@/lib/wishlist-validation";
import { mergeCustomerWishlist } from "@/lib/customer-wishlist";
import { cartJson, requireCustomerCartAccess, withCartApiErrors } from "@/lib/cart-api";

export const POST = withCartApiErrors(async (request: Request) => {
  const access = await requireCustomerCartAccess(request);
  if (!access.ok) return access.response;
  const parsed = mergeWishlistSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return cartJson({ error: "Wishlist data is invalid.", code: "INVALID_WISHLIST" }, 400);
  // The authenticated session remains the sole source of the target account.
  // This client value is only a stale-session assertion to prevent a queued
  // browser merge from transferring items after an account switch.
  if (parsed.data.expectedUserId !== access.userId) {
    return cartJson({ error: "Your account changed before the wishlist could sync. Reload and retry.", code: "CUSTOMER_SESSION_CHANGED" }, 409);
  }
  return cartJson(await mergeCustomerWishlist(access.userId, parsed.data.productIds));
});
