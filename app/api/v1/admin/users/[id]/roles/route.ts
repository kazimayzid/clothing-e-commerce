import { NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireSuperAdminApi } from "@/lib/admin-access";
import { appendAdminAuditLog } from "@/lib/admin-audit";
import { canChangeCouponManagerMembership } from "@/lib/coupon-assignment-policy";

const schema = z.object({ roleIds: z.array(z.string().uuid()).max(50).refine((ids) => new Set(ids).size === ids.length) });

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const access = await requireSuperAdminApi();
  if (access.response) return access.response;
  const { id: userId } = await params;
  if (userId === access.context.userId) return NextResponse.json({ error: "You cannot change your own role assignments." }, { status: 403 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Role assignments are invalid." }, { status: 400 });
  const roles = await prisma.role.findMany({ where: { id: { in: parsed.data.roleIds }, scope: "ADMIN", isSuperAdmin: false }, select: { id: true, permissions: { where: { permission: { resource: "coupons", action: "manage" } }, select: { permissionId: true } } } });
  if (roles.length !== parsed.data.roleIds.length) return NextResponse.json({ error: "One or more roles cannot be assigned to an admin account." }, { status: 400 });
  const target = await prisma.user.findFirst({
    where: { id: userId, roles: { some: { role: { scope: "ADMIN" } } } },
    select: { id: true, name: true, email: true, isProtectedSuperAdmin: true, roles: { select: { role: { select: { id: true, name: true, isSuperAdmin: true } } } } },
  });
  if (!target) return NextResponse.json({ error: "User not found." }, { status: 404 });
  if (target.isProtectedSuperAdmin) return NextResponse.json({ error: "The Protected Super Admin account cannot have its role assignments changed." }, { status: 403 });
  const saved = await prisma.$transaction(async (tx) => {
    const actor = await tx.user.findUnique({ where: { id: access.context.userId }, select: { isProtectedSuperAdmin: true, isActive: true } });
    const currentTarget = await tx.user.findUnique({ where: { id: userId }, select: { isProtectedSuperAdmin: true, roles: { where: { role: { scope: "ADMIN", isSuperAdmin: true } }, select: { roleId: true } } } });
    if (!actor?.isActive || !currentTarget || currentTarget.isProtectedSuperAdmin) return false;
    const beforeRoleIds = await tx.userRole.findMany({ where: { userId, role: { scope: "ADMIN", isSuperAdmin: false } }, select: { role: { select: { id: true, name: true } } } });
    const existingIds = new Set(beforeRoleIds.map(({ role }) => role.id));
    const currentRequestedRoles = await tx.role.findMany({ where: { id: { in: roles.map(({ id: roleId }) => roleId) }, scope: "ADMIN", isSuperAdmin: false }, select: { id: true, permissions: { where: { permission: { resource: "coupons", action: "manage" } }, select: { permissionId: true } } } });
    const newCouponManagerRole = currentRequestedRoles.some((role) => role.permissions.length > 0 && !existingIds.has(role.id));
    if (!canChangeCouponManagerMembership({
      actorIsProtectedSuperAdmin: actor.isProtectedSuperAdmin,
      targetIsSuperAdmin: currentTarget.roles.length > 0,
      roleGrantsCouponManage: newCouponManagerRole,
      alreadyAssigned: false,
    })) return false;
    await tx.userRole.deleteMany({ where: { userId, role: { scope: "ADMIN", isSuperAdmin: false } } });
    if (roles.length) await tx.userRole.createMany({ data: roles.map(({ id: roleId }) => ({ userId, roleId })) });
    const afterRoles = await tx.role.findMany({ where: { id: { in: roles.map(({ id }) => id) } }, select: { id: true, name: true } });
    await appendAdminAuditLog(tx, {
      actor: access.context, request, action: "user.roles_updated", category: "USER_ACCESS", riskLevel: "CRITICAL",
      description: `Updated admin roles for ${target.name}.`, targetType: "USER", targetId: target.id, targetName: target.name, targetEmail: target.email,
      beforeState: beforeRoleIds.map(({ role }) => ({ id: role.id, name: role.name })), afterState: afterRoles,
    });
    return true;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  if (!saved) return NextResponse.json({ error: "Only the Protected Super Admin can grant another Super Admin membership in a role with coupons:manage." }, { status: 403 });
  return NextResponse.json({ saved: true, superAdminAssignmentPreserved: target.roles.some(({ role }) => role.isSuperAdmin) });
}
