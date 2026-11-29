import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireCustomerCartAccess, withCartApiErrors, cartJson } from "@/lib/cart-api";
import { customerProfileUpdateSchema } from "@/lib/customer-validation";

export const GET = withCartApiErrors(async (request: Request) => {
  const access = await requireCustomerCartAccess(request);
  if (!access.ok) return access.response;
  const user = await prisma.user.findUnique({ where: { id: access.userId }, select: { id: true, name: true, email: true, emailVerified: true, createdAt: true, customerProfile: { select: { phone: true, status: true } } } });
  if (!user) return cartJson({ error: "Customer account not found.", code: "CUSTOMER_NOT_FOUND" }, 404);
  return cartJson({ profile: { ...user, createdAt: user.createdAt.toISOString(), phone: user.customerProfile?.phone ?? null, status: user.customerProfile?.status ?? "ACTIVE" } });
});

export const PATCH = withCartApiErrors(async (request: Request) => {
  const access = await requireCustomerCartAccess(request);
  if (!access.ok) return access.response;
  const parsed = customerProfileUpdateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return cartJson({ error: "Profile information is invalid.", code: "INVALID_PROFILE" }, 400);
  const { name, phone } = parsed.data;
  const user = await prisma.$transaction(async (tx) => {
    if (name !== undefined) await tx.user.update({ where: { id: access.userId }, data: { name } });
    if (phone !== undefined) await tx.customerProfile.upsert({ where: { userId: access.userId }, update: { phone }, create: { userId: access.userId, phone } });
    return tx.user.findUniqueOrThrow({ where: { id: access.userId }, select: { id: true, name: true, email: true, emailVerified: true, createdAt: true, customerProfile: { select: { phone: true, status: true } } } });
  });
  return NextResponse.json({ profile: { ...user, createdAt: user.createdAt.toISOString(), phone: user.customerProfile?.phone ?? null, status: user.customerProfile?.status ?? "ACTIVE" } }, { headers: { "Cache-Control": "private, no-store" } });
});
