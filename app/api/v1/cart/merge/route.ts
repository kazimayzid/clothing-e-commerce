import { guestCartMergeSchema } from "@/lib/cart-validation";
import { mergeGuestCart } from "@/lib/customer-cart";
import { cartJson, requireCustomerCartAccess, withCartApiErrors } from "@/lib/cart-api";

export const POST = withCartApiErrors(async (request: Request) => {
  const access = await requireCustomerCartAccess(request);
  if (!access.ok) return access.response;
  const parsed = guestCartMergeSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return cartJson({ error: "Guest cart data is invalid. Review the guest cart and try again.", code: "INVALID_GUEST_CART" }, 400);
  return cartJson(await mergeGuestCart(access.userId, parsed.data));
});
