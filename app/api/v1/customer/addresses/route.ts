import { cartJson, requireCustomerCartAccess, withCartApiErrors } from "@/lib/cart-api";
import { createCustomerAddress, listCustomerAddresses } from "@/lib/customer-addresses";
import { customerAddressCreateSchema } from "@/lib/customer-address-validation";

export const GET = withCartApiErrors(async (request: Request) => {
  const access = await requireCustomerCartAccess(request);
  if (!access.ok) return access.response;
  return cartJson({ addresses: await listCustomerAddresses(access.userId) });
});

export const POST = withCartApiErrors(async (request: Request) => {
  const access = await requireCustomerCartAccess(request);
  if (!access.ok) return access.response;
  const parsed = customerAddressCreateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return cartJson({ error: "Address details are invalid.", code: "INVALID_ADDRESS" }, 400);
  return cartJson({ address: await createCustomerAddress(access.userId, parsed.data) }, 201);
});
