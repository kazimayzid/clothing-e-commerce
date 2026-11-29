import { z } from "zod";
import { cartJson, requireCustomerCartAccess, withCartApiErrors } from "@/lib/cart-api";
import { deleteCustomerAddress, updateCustomerAddress } from "@/lib/customer-addresses";
import { customerAddressUpdateSchema } from "@/lib/customer-address-validation";

type Context = { params: Promise<{ id: string }> };

export const PATCH = withCartApiErrors(async (request: Request, context: Context) => {
  const access = await requireCustomerCartAccess(request);
  if (!access.ok) return access.response;
  const { id } = await context.params;
  if (!z.uuid().safeParse(id).success) return cartJson({ error: "Saved address not found.", code: "ADDRESS_NOT_FOUND" }, 404);
  const parsed = customerAddressUpdateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return cartJson({ error: "Address details are invalid.", code: "INVALID_ADDRESS" }, 400);
  return cartJson({ address: await updateCustomerAddress(access.userId, id, parsed.data) });
});

export const DELETE = withCartApiErrors(async (request: Request, context: Context) => {
  const access = await requireCustomerCartAccess(request);
  if (!access.ok) return access.response;
  const { id } = await context.params;
  if (!z.uuid().safeParse(id).success) return cartJson({ error: "Saved address not found.", code: "ADDRESS_NOT_FOUND" }, 404);
  return cartJson(await deleteCustomerAddress(access.userId, id));
});
