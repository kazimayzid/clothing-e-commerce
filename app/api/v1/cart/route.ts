import { addCartItemSchema } from "@/lib/cart-validation";
import { addCustomerCartItem, clearCustomerCart, getCustomerCart } from "@/lib/customer-cart";
import { cartJson, requireCustomerCartAccess, withCartApiErrors } from "@/lib/cart-api";

export const GET = withCartApiErrors(async (request: Request) => {
  const access = await requireCustomerCartAccess(request);
  if (!access.ok) return access.response;
  return cartJson({ cart: await getCustomerCart(access.userId) });
});

export const POST = withCartApiErrors(async (request: Request) => {
  const access = await requireCustomerCartAccess(request);
  if (!access.ok) return access.response;
  const parsed = addCartItemSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return cartJson({ error: "Cart item or quantity is invalid.", code: "INVALID_CART_ITEM" }, 400);
  return cartJson({ cart: await addCustomerCartItem(access.userId, parsed.data.variantId, parsed.data.quantity) }, 201);
});

export const DELETE = withCartApiErrors(async (request: Request) => {
  const access = await requireCustomerCartAccess(request);
  if (!access.ok) return access.response;
  return cartJson({ cart: await clearCustomerCart(access.userId) });
});
