import { NextResponse } from "next/server";
import { requireAdminApiPermission } from "@/lib/admin-access";
import { prisma } from "@/lib/prisma";
import { customerOnlyWhere, customerStatusWhere, withCustomerApiErrors } from "@/lib/customer-management";
import { customerListQuerySchema, inclusiveDateEnd } from "@/lib/customer-validation";

async function getCustomers(request: Request) {
  const authorization = await requireAdminApiPermission("customers:read");
  if ("response" in authorization) return authorization.response;

  const parsed = customerListQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return NextResponse.json({ error: "Customer filters are invalid.", fields: parsed.error.flatten().fieldErrors }, { status: 400 });
  const filters = parsed.data;
  if (filters.registeredFrom && filters.registeredTo && filters.registeredFrom > filters.registeredTo) {
    return NextResponse.json({ error: "Registration start date must be before the end date." }, { status: 400 });
  }

  const search = filters.q ? {
    OR: [
      { name: { contains: filters.q, mode: "insensitive" as const } },
      { email: { contains: filters.q, mode: "insensitive" as const } },
      { customerProfile: { is: { phone: { contains: filters.q, mode: "insensitive" as const } } } },
    ],
  } : {};
  const registration = filters.registeredFrom || filters.registeredTo ? {
    createdAt: {
      ...(filters.registeredFrom ? { gte: filters.registeredFrom } : {}),
      ...(filters.registeredTo ? { lte: inclusiveDateEnd(filters.registeredTo) } : {}),
    },
  } : {};
  const customerScope = customerOnlyWhere;
  const pageWhere = { AND: [customerScope, customerStatusWhere(filters.status), search, registration] };
  const activeWhere = { AND: [customerScope, customerStatusWhere("ACTIVE")] };
  const blockedWhere = { AND: [customerScope, customerStatusWhere("BLOCKED")] };
  const deletedWhere = { AND: [customerScope, customerStatusWhere("DELETED")] };
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  const [users, total, totalCustomers, activeCustomers, blockedCustomers, deletedCustomers, newCustomers] = await Promise.all([
    prisma.user.findMany({
      where: pageWhere,
      orderBy: filters.sort === "name" ? [{ name: filters.direction }, { id: "asc" }] : [{ createdAt: filters.direction }, { id: "asc" }],
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
      select: {
        id: true,
        name: true,
        email: true,
        emailVerified: true,
        createdAt: true,
        customerProfile: { select: { phone: true, status: true } },
      },
    }),
    prisma.user.count({ where: pageWhere }),
    prisma.user.count({ where: customerScope }),
    prisma.user.count({ where: activeWhere }),
    prisma.user.count({ where: blockedWhere }),
    prisma.user.count({ where: deletedWhere }),
    prisma.user.count({ where: { AND: [customerScope, customerStatusWhere("ACTIVE"), { createdAt: { gte: thirtyDaysAgo } }] } }),
  ]);

  return NextResponse.json({
    customers: users.map((user) => ({
      id: user.id,
      name: user.name,
      email: user.email,
      emailVerified: user.emailVerified,
      createdAt: user.createdAt.toISOString(),
      phone: user.customerProfile?.phone ?? null,
      status: user.customerProfile?.status ?? "ACTIVE",
    })),
    pagination: { page: filters.page, pageSize: filters.pageSize, total, totalPages: Math.ceil(total / filters.pageSize) },
    stats: { total: totalCustomers, active: activeCustomers, blocked: blockedCustomers, deleted: deletedCustomers, newLast30Days: newCustomers },
  }, { headers: { "Cache-Control": "private, no-store" } });
}

export const GET = withCustomerApiErrors(getCustomers);
