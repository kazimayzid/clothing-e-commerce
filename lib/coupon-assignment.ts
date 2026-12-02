import "server-only";

import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";

type CouponAssignmentDb = PrismaClient | Prisma.TransactionClient;

export type CouponManagerOption = {
  id: string;
  name: string;
  email: string;
  isProtectedSuperAdmin: boolean;
  eligible: boolean;
};

export async function getEligibleCouponManagerIds(db: CouponAssignmentDb = prisma) {
  const protectedAccounts = await db.user.findMany({
    where: { isProtectedSuperAdmin: true },
    select: { id: true },
    take: 2,
  });
  if (protectedAccounts.length !== 1) return new Set<string>();

  const protectedUserId = protectedAccounts[0]!.id;
  const permission = await db.permission.findUnique({
    where: { resource_action: { resource: "coupons", action: "manage" } },
    select: { id: true },
  });
  if (!permission) return new Set([protectedUserId]);

  const roleGrants = await db.rolePermission.findMany({
    where: { permissionId: permission.id, role: { scope: "ADMIN", isSuperAdmin: false } },
    select: { roleId: true },
  });
  const roleIds = [...new Set(roleGrants.map(({ roleId }) => roleId))];
  if (!roleIds.length) return new Set([protectedUserId]);

  const grantEvents = await db.adminAuditLog.findMany({
    where: {
      roleId: { in: roleIds },
      permissionId: permission.id,
      permissionKey: "coupons:manage",
      action: "permission.granted",
      actorUserId: protectedUserId,
    },
    select: { roleId: true },
  });
  const authorizedRoleIds = new Set(grantEvents.map(({ roleId }) => roleId).filter((roleId): roleId is string => Boolean(roleId)));

  const authorizedUsers = authorizedRoleIds.size
    ? await db.user.findMany({
        where: {
          isActive: true,
          roles: { some: { role: { scope: "ADMIN", isSuperAdmin: true } } },
          AND: [{ roles: { some: { roleId: { in: [...authorizedRoleIds] } } } }],
        },
        select: { id: true },
      })
    : [];
  return new Set([protectedUserId, ...authorizedUsers.map(({ id }) => id)]);
}

export async function isEligibleCouponManager(userId: string, db: CouponAssignmentDb = prisma) {
  return (await getEligibleCouponManagerIds(db)).has(userId);
}

export async function hasExplicitCouponReadPermission(userId: string) {
  const matchingRoles = await prisma.userRole.findMany({
    where: {
      userId,
      role: {
        scope: "ADMIN",
        permissions: { some: { permission: { resource: "coupons", action: "read" } } },
      },
    },
    select: { userId: true },
    take: 1,
  });
  return matchingRoles.length > 0;
}

export async function listCouponManagerOptions(couponId?: string): Promise<CouponManagerOption[]> {
  const eligibleIds = await getEligibleCouponManagerIds();
  const assignments = couponId
    ? await prisma.couponAssignment.findMany({
        where: { couponId },
        select: { user: { select: { id: true, name: true, email: true, isProtectedSuperAdmin: true, isActive: true } } },
      })
    : [];
  const assignedIds = assignments.map(({ user }) => user.id);
  const ids = [...new Set([...eligibleIds, ...assignedIds])];
  if (!ids.length) return [];

  const users = await prisma.user.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true, email: true, isProtectedSuperAdmin: true, isActive: true },
    orderBy: [{ isProtectedSuperAdmin: "desc" }, { name: "asc" }, { id: "asc" }],
  });
  return users.map((user) => ({
    id: user.id,
    name: user.name,
    email: user.email,
    isProtectedSuperAdmin: user.isProtectedSuperAdmin,
    eligible: user.isProtectedSuperAdmin || (eligibleIds.has(user.id) && user.isActive),
  }));
}
