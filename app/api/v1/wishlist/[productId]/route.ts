import { cartJson, requireCustomerCartAccess, withCartApiErrors } from "@/lib/cart-api";
import { removeCustomerWishlistItem } from "@/lib/customer-wishlist";
import { wishlistProductIdSchema } from "@/lib/wishlist-validation";

type RouteContext = { params: Promise<{ productId: string }> };

export const DELETE = withCartApiErrors(async (request: Request, context: RouteContext) => {
  const access = await requireCustomerCartAccess(request);
  if (!access.ok) return access.response;
  const { productId } = await context.params;
  const parsed = wishlistProductIdSchema.safeParse(productId);
  if (!parsed.success) return cartJson({ error: "Wishlist item not found.", code: "WISHLIST_ITEM_NOT_FOUND" }, 404);
  return cartJson({ wishlist: await removeCustomerWishlistItem(access.userId, parsed.data) });
});
