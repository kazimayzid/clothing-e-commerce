import { z } from "zod";
import { cartJson, requireCustomerCartAccess, withCartApiErrors } from "@/lib/cart-api";
import { setDefaultCustomerAddress } from "@/lib/customer-addresses";

type Context = { params: Promise<{ id: string }> };

export const POST = withCartApiErrors(async (request: Request, context: Context) => {
  const access = await requireCustomerCartAccess(request);
  if (!access.ok) return access.response;
  const { id } = await context.params;
  if (!z.uuid().safeParse(id).success) return cartJson({ error: "Saved address not found.", code: "ADDRESS_NOT_FOUND" }, 404);
  return cartJson({ address: await setDefaultCustomerAddress(access.userId, id) });
});
