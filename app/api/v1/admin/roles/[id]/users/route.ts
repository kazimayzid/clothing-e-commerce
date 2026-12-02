import { NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireSuperAdminApi } from "@/lib/admin-access";
import { appendAdminAuditLog } from "@/lib/admin-audit";
import { canChangeCouponManagerMembership } from "@/lib/coupon-assignment-policy";

const schema = z.object({ userIds: z.array(z.string().min(1)).max(500).refine((ids) => new Set(ids).size === ids.length) });

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const access = await requireSuperAdminApi();
  if (access.response) return access.response;
  const { id: roleId } = await params;
  if (!z.uuid().safeParse(roleId).success) return NextResponse.json({ error: "Role not found." }, { status: 404 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "User assignments are invalid." }, { status: 400 });
  const role = await prisma.role.findUnique({ where: { id: roleId }, select: { id: true, name: true, scope: true, isSuperAdmin: true, permissions: { where: { permission: { resource: "coupons", action: "manage" } }, select: { permissionId: true } } } });
  if (!role || role.scope !== "ADMIN") return NextResponse.json({ error: "Role not found." }, { status: 404 });
  if (role.isSuperAdmin) return NextResponse.json({ error: "The protected Super Admin role cannot be managed here." }, { status: 403 });
  const users = await prisma.user.findMany({
    where: { id: { in: parsed.data.userIds }, roles: { some: { role: { scope: "ADMIN" } } } },
    select: { id: true, name: true, email: true, isProtectedSuperAdmin: true },
  });
  if (users.length !== parsed.data.userIds.length) return NextResponse.json({ error: "Only existing Admin or Staff accounts can be assigned to this role." }, { status: 400 });
  if (users.some(({ isProtectedSuperAdmin }) => isProtectedSuperAdmin)) return NextResponse.json({ error: "The Protected Super Admin account cannot have its role assignments changed." }, { status: 403 });

  const saved = await prisma.$transaction(async (tx) => {
    const actor = await tx.user.findUnique({ where: { id: access.context.userId }, select: { isProtectedSuperAdmin: true, isActive: true } });
    if (!actor?.isActive) return false;
    const targetSuperAdmins = await tx.user.findMany({
      where: { id: { in: parsed.data.userIds.filter((userId) => userId !== access.context.userId) }, roles: { some: { role: { scope: "ADMIN", isSuperAdmin: true } } } },
      select: { id: true },
    });
    const existingSuperAdminAssignments = await tx.userRole.findMany({ where: { roleId, userId: { in: targetSuperAdmins.map(({ id: userId }) => userId) } }, select: { userId: true } });
    const existingSuperAdminIds = new Set(existingSuperAdminAssignments.map(({ userId }) => userId));
    const currentRole = await tx.role.findUnique({ where: { id: roleId }, select: { permissions: { where: { permission: { resource: "coupons", action: "manage" } }, select: { permissionId: true } } } });
    const grantsCouponManage = (currentRole?.permissions.length ?? 0) > 0;
    if (targetSuperAdmins.some(({ id: userId }) => !canChangeCouponManagerMembership({
      actorIsProtectedSuperAdmin: actor.isProtectedSuperAdmin,
      targetIsSuperAdmin: true,
      roleGrantsCouponManage: grantsCouponManage,
      alreadyAssigned: existingSuperAdminIds.has(userId),
    }))) return false;

    const before = await tx.userRole.findMany({ where: { roleId }, select: { user: { select: { id: true, name: true, email: true } } } });
    const currentSelfAssignment = await tx.userRole.findUnique({ where: { userId_roleId: { userId: access.context.userId, roleId } }, select: { userId: true } });
    const protectedAssignments = await tx.userRole.findMany({ where: { roleId, user: { isProtectedSuperAdmin: true } }, select: { userId: true } });
    const preservedIds = [access.context.userId, ...protectedAssignments.map(({ userId }) => userId)];
    const managedIds = users.map(({ id }) => id).filter((id) => id !== access.context.userId);
    await tx.userRole.deleteMany({ where: { roleId, userId: { notIn: preservedIds } } });
    if (managedIds.length) await tx.userRole.createMany({ data: managedIds.map((userId) => ({ userId, roleId })) });
    if (!currentSelfAssignment && parsed.data.userIds.includes(access.context.userId)) {
      // Ignore client attempts to assign the current account to a role.
    }
    const after = await tx.userRole.findMany({ where: { roleId }, select: { user: { select: { id: true, name: true, email: true } } } });
    await appendAdminAuditLog(tx, {
      actor: access.context, request, action: "role.users_updated", category: "USER_ACCESS", riskLevel: "CRITICAL",
      description: `Updated user assignments for role ${role.name}.`, targetType: "ROLE", targetId: roleId, targetName: role.name, roleId, roleName: role.name,
      beforeState: before.map(({ user }) => user), afterState: after.map(({ user }) => user),
    });
    return true;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  if (!saved) return NextResponse.json({ error: "Only the Protected Super Admin can assign another Super Admin to a role with coupons:manage." }, { status: 403 });
  return NextResponse.json({ saved: true });
}
