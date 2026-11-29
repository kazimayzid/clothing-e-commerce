import { NextResponse } from "next/server";
import { requireAdminApiPermission } from "@/lib/admin-access";
import { customerOnlyWhere, withCustomerApiErrors } from "@/lib/customer-management";
import { prisma } from "@/lib/prisma";

type Context = { params: Promise<{ id: string }> };

async function getAddresses(_request: Request, { params }: Context) {
  const authorization = await requireAdminApiPermission("customers:read");
  if ("response" in authorization) return authorization.response;
  const { id } = await params;
  const customer = await prisma.user.findFirst({ where: { id, ...customerOnlyWhere }, select: { id: true } });
  if (!customer) return NextResponse.json({ error: "Customer not found." }, { status: 404 });
  const addresses = await prisma.customerAddress.findMany({
    where: { userId: id },
    orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
  });
  return NextResponse.json({ addresses: addresses.map((address) => ({ ...address, createdAt: address.createdAt.toISOString(), updatedAt: address.updatedAt.toISOString() })) }, { headers: { "Cache-Control": "private, no-store" } });
}

export const GET = withCustomerApiErrors(getAddresses);
