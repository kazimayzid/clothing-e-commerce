import { NextResponse } from "next/server";
import { requireAdminApiPermission } from "@/lib/admin-access";
import { appendAdminAuditLog } from "@/lib/admin-audit";
import { customerOnlyWhere, withCustomerApiErrors } from "@/lib/customer-management";
import { prisma } from "@/lib/prisma";
import { customerProfileUpdateSchema } from "@/lib/customer-validation";

type Context = { params: Promise<{ id: string }> };

async function getCustomer(_request: Request, { params }: Context) {
  const authorization = await requireAdminApiPermission("customers:read");
  if ("response" in authorization) return authorization.response;
  const orderAuthorization = await requireAdminApiPermission("orders:read");
  const canReadOrders = !("response" in orderAuthorization);
  const { id } = await params;
  const customer = await prisma.user.findFirst({
    where: { id, ...customerOnlyWhere },
    select: {
      id: true,
      name: true,
      email: true,
      emailVerified: true,
      createdAt: true,
      customerProfile: { select: { phone: true, status: true, blockedAt: true, blockReason: true, deletedAt: true } },
      customerAddresses: { orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }] },
    },
  });
  if (!customer) return NextResponse.json({ error: "Customer not found." }, { status: 404 });
  const orders = canReadOrders ? await prisma.order.findMany({
    where: { userId: id },
    orderBy: { createdAt: "desc" },
    select: { id: true, orderNumber: true, status: true, paymentStatus: true, total: true, currency: true, createdAt: true, contactName: true, contactEmail: true, contactPhone: true, shippingName: true, shippingPhone: true, shippingCountry: true, shippingState: true, shippingCity: true, shippingPostalCode: true, shippingAddressLine1: true, shippingAddressLine2: true, items: { orderBy: { createdAt: "asc" }, select: { id: true, productTitle: true, productSlug: true, productImageUrl: true, sku: true, variantName: true, quantity: true, unitPrice: true, lineTotal: true } } },
  }) : [];
  const activity = await prisma.adminAuditLog.findMany({
    where: { targetType: "CUSTOMER", targetId: id, success: true },
    orderBy: { createdAt: "desc" },
    take: 20,
    select: { id: true, action: true, description: true, createdAt: true, actorName: true },
  });
  return NextResponse.json({
    customer: {
      id: customer.id,
      name: customer.name,
      email: customer.email,
      emailVerified: customer.emailVerified,
      createdAt: customer.createdAt.toISOString(),
      phone: customer.customerProfile?.phone ?? null,
      status: customer.customerProfile?.status ?? "ACTIVE",
      blockedAt: customer.customerProfile?.blockedAt?.toISOString() ?? null,
      blockReason: customer.customerProfile?.blockReason ?? null,
      deletedAt: customer.customerProfile?.deletedAt?.toISOString() ?? null,
      addresses: customer.customerAddresses.map((address) => ({ ...address, createdAt: address.createdAt.toISOString(), updatedAt: address.updatedAt.toISOString() })),
      orders: orders.map((order) => ({ ...order, total: Number(order.total.toFixed(2)), createdAt: order.createdAt.toISOString(), itemCount: order.items.length, items: order.items.map((item) => ({ ...item, unitPrice: Number(item.unitPrice.toFixed(2)), lineTotal: Number(item.lineTotal.toFixed(2)) })) })),
      ordersVisible: canReadOrders,
      activity: activity.map((entry) => ({ ...entry, createdAt: entry.createdAt.toISOString() })),
    },
  }, { headers: { "Cache-Control": "private, no-store" } });
}

async function updateCustomer(request: Request, { params }: Context) {
  const authorization = await requireAdminApiPermission("customers:update");
  if ("response" in authorization) return authorization.response;
  const parsed = customerProfileUpdateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Customer profile fields are invalid.", fields: parsed.error.flatten().fieldErrors }, { status: 400 });
  const { id } = await params;
  const before = await prisma.user.findFirst({
    where: { id, ...customerOnlyWhere },
    select: { id: true, name: true, email: true, customerProfile: { select: { phone: true, status: true } } },
  });
  if (!before) return NextResponse.json({ error: "Customer not found." }, { status: 404 });
  if (before.customerProfile?.status === "DELETED") return NextResponse.json({ error: "Deleted customer accounts cannot be edited or reactivated." }, { status: 409 });

  const name = parsed.data.name;
  const phone = parsed.data.phone === "" ? null : parsed.data.phone;
  const changedFields = [
    ...(name !== undefined && name !== before.name ? ["name"] : []),
    ...(phone !== undefined && phone !== (before.customerProfile?.phone ?? null) ? ["phone"] : []),
  ];
  if (!changedFields.length) return NextResponse.json({ customer: { id, name: before.name, phone: before.customerProfile?.phone ?? null } });

  const after = await prisma.$transaction(async (tx) => {
    if (name !== undefined) await tx.user.update({ where: { id }, data: { name } });
    const profile = await tx.customerProfile.upsert({
      where: { userId: id },
      update: phone === undefined ? {} : { phone },
      create: { userId: id, ...(phone === undefined ? {} : { phone }) },
      select: { phone: true, status: true },
    });
    const result = { id, name: name ?? before.name, email: before.email, phone: profile.phone, status: profile.status };
    await appendAdminAuditLog(tx, {
      actor: authorization.context,
      request,
      action: "customers.profile_updated",
      category: "CUSTOMER",
      riskLevel: "MEDIUM",
      description: `Updated profile details for customer ${before.name}.`,
      targetType: "CUSTOMER",
      targetId: id,
      targetName: before.name,
      targetEmail: before.email,
      beforeState: { name: before.name, phone: before.customerProfile?.phone ?? null },
      afterState: { name: result.name, phone: result.phone },
      changedFields,
    });
    return result;
  });
  return NextResponse.json({ customer: after });
}

export const GET = withCustomerApiErrors(getCustomer);
export const PATCH = withCustomerApiErrors(updateCustomer);
