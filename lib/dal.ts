import "server-only";

import { cache } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getAdminAccessContext, hasPermission } from "@/lib/admin-access";
import { isCustomerBlocked, isCustomerDeleted, isCustomerOnlyAccount } from "@/lib/customer-policy";


export const getCurrentSession = cache(async () => {
  return auth.api.getSession({
    headers: await headers(),
  });
});

export async function requireUser() {
  const session = await getCurrentSession();

  if (!session) {
    redirect("/sign-in");
  }

  return session;
}

const getCustomerAccess = cache(async (userId: string) => {
  return prisma.user.findUnique({
    where: { id: userId },
    select: {
      isActive: true,
      customerProfile: { select: { status: true } },
      roles: {
        select: {
          role: { select: { scope: true } },
        },
      },
    },
  });
});

export async function requireCustomer() {
  const session = await getCurrentSession();

  if (!session) redirect("/sign-in");

  const access = await getCustomerAccess(session.user.id);
  const customerScopes = access?.roles.map(({ role }) => role.scope) ?? [];

  if (isCustomerDeleted(access?.customerProfile?.status)) redirect("/sign-in?reason=account-deleted");
  if (!access?.isActive || !isCustomerOnlyAccount(customerScopes)) redirect("/");
  if (isCustomerBlocked(access.customerProfile?.status)) {
    redirect("/sign-in?reason=customer-blocked");
  }
  return session;
}

export async function requireAdmin() {
  const session = await getCurrentSession();

  if (!session) redirect("/admin/sign-in");

  const access = await getAdminAccessContext(session.user.id);
  const isInternal = Boolean(access?.roles.length);
  if (!access?.isActive || !isInternal) {
    redirect("/admin/forbidden");
  }

  return { session, access };
}

export async function requirePermission(resource: string, action: string) {
  const { session, access } = await requireAdmin();
  const allowed = hasPermission(access, `${resource}:${action}`);

  if (!allowed) {
    redirect("/admin/forbidden");
  }

  return session;
}
