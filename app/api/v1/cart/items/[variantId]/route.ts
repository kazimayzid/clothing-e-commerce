import { z } from "zod";
import { updateCartItemSchema } from "@/lib/cart-validation";
import { removeCustomerCartItem, setCustomerCartItemQuantity } from "@/lib/customer-cart";
import { cartJson, requireCustomerCartAccess, withCartApiErrors } from "@/lib/cart-api";

type RouteContext = { params: Promise<{ variantId: string }> };

export const PATCH = withCartApiErrors(async (request: Request, context: RouteContext) => {
  const access = await requireCustomerCartAccess(request);
  if (!access.ok) return access.response;
  const { variantId } = await context.params;
  if (!z.uuid().safeParse(variantId).success) return cartJson({ error: "Cart item not found.", code: "CART_ITEM_NOT_FOUND" }, 404);
  const parsed = updateCartItemSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return cartJson({ error: "Quantity must be an integer from 1 to 100.", code: "INVALID_QUANTITY" }, 400);
  return cartJson({ cart: await setCustomerCartItemQuantity(access.userId, variantId, parsed.data.quantity) });
});

export const DELETE = withCartApiErrors(async (request: Request, context: RouteContext) => {
  const access = await requireCustomerCartAccess(request);
  if (!access.ok) return access.response;
  const { variantId } = await context.params;
  if (!z.uuid().safeParse(variantId).success) return cartJson({ error: "Cart item not found.", code: "CART_ITEM_NOT_FOUND" }, 404);
  return cartJson({ cart: await removeCustomerCartItem(access.userId, variantId) });
});
