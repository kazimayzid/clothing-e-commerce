import { NextResponse } from "next/server";
import { requireAdminApiPermission } from "@/lib/admin-access";
import { prisma } from "@/lib/prisma";
import { withCustomerApiErrors } from "@/lib/customer-management";
import { z } from "zod";

const querySchema = z.object({ page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(20), q: z.string().trim().max(120).default("") });

async function getGuestCheckoutContacts(request: Request) {
  const authorization = await requireAdminApiPermission("customers:read");
  if ("response" in authorization) return authorization.response;
  const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return NextResponse.json({ error: "Guest contact filters are invalid." }, { status: 400 });
  const { page, pageSize, q } = parsed.data;
  const where = { userId: null, guestSessionId: { not: null }, ...(q ? { OR: [ { contactName: { contains: q, mode: "insensitive" as const } }, { contactEmail: { contains: q, mode: "insensitive" as const } }, { contactPhone: { contains: q, mode: "insensitive" as const } }, { orderNumber: { contains: q, mode: "insensitive" as const } } ] } : {}) };
  const [orders, total] = await Promise.all([
    prisma.order.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * pageSize, take: pageSize, select: { id: true, orderNumber: true, contactName: true, contactEmail: true, contactPhone: true, createdAt: true, status: true, total: true, currency: true, _count: { select: { items: true } } } }),
    prisma.order.count({ where }),
  ]);
  const emails = [...new Set(orders.map((order) => order.contactEmail))];
  const phones = [...new Set(orders.map((order) => order.contactPhone))];
  const [emailCounts, phoneCounts] = await Promise.all([
    emails.length ? prisma.order.groupBy({ by: ["contactEmail"], where: { userId: null, guestSessionId: { not: null }, contactEmail: { in: emails } }, _count: { _all: true } }) : [],
    phones.length ? prisma.order.groupBy({ by: ["contactPhone"], where: { userId: null, guestSessionId: { not: null }, contactPhone: { in: phones } }, _count: { _all: true } }) : [],
  ]);
  const emailCountByValue = new Map(emailCounts.map((entry) => [entry.contactEmail, entry._count._all]));
  const phoneCountByValue = new Map(phoneCounts.map((entry) => [entry.contactPhone, entry._count._all]));
  return NextResponse.json({ guestOrders: orders.map((order) => ({ ...order, createdAt: order.createdAt.toISOString(), total: Number(order.total.toFixed(2)), currency: order.currency.trim(), lineCount: order._count.items, possibleEmailMatchOrders: emailCountByValue.get(order.contactEmail) ?? 1, possiblePhoneMatchOrders: phoneCountByValue.get(order.contactPhone) ?? 1 })), pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) } }, { headers: { "Cache-Control": "private, no-store" } });
}

export const GET = withCustomerApiErrors(getGuestCheckoutContacts);
