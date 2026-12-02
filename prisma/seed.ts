import "dotenv/config";

import { Prisma, PrismaClient } from "../generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { ADMIN_PERMISSION_CATALOG } from "../lib/admin-permission-catalog";
import { resolveSafeProtectedSuperAdminTarget } from "../lib/seed-protection-policy";

const connectionString = process.env.DATABASE_URL;
const initialAdminEmail = process.env.INITIAL_ADMIN_EMAIL
  ?.trim()
  .toLowerCase();
const initialSuperAdminConfirmation = process.env.INITIAL_SUPER_ADMIN_CONFIRMATION;

if (!connectionString) {
  throw new Error("DATABASE_URL is missing");
}

if (!initialAdminEmail) {
  throw new Error("INITIAL_ADMIN_EMAIL is missing");
}

const adapter = new PrismaPg({ connectionString });
const prisma = new PrismaClient({ adapter });

async function main() {
  const configuredAdminEmail = initialAdminEmail;
  if (!configuredAdminEmail) {
    throw new Error("INITIAL_ADMIN_EMAIL is missing");
  }
  let bootstrapAdminUserId: string | undefined;

  await prisma.$transaction(async (tx) => {
    const matchingAccounts = await tx.user.findMany({
      where: { email: { equals: configuredAdminEmail, mode: "insensitive" } },
      select: { id: true, email: true, emailVerified: true },
      take: 2,
    });
    const protectedUsers = await tx.user.findMany({
      where: { isProtectedSuperAdmin: true },
      select: { id: true },
    });
    const adminUser = resolveSafeProtectedSuperAdminTarget({
      configuredEmail: configuredAdminEmail,
      matchingAccounts,
      currentlyProtectedUserIds: protectedUsers.map(({ id }) => id),
      confirmation: initialSuperAdminConfirmation,
    });
    bootstrapAdminUserId = adminUser.id;
    await tx.user.updateMany({
      where: { isProtectedSuperAdmin: true, id: { not: adminUser.id } },
      data: { isProtectedSuperAdmin: false },
    });
    await tx.user.update({
      where: { id: adminUser.id },
      data: { isProtectedSuperAdmin: true },
    });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

  if (!bootstrapAdminUserId) {
    throw new Error("The verified bootstrap account could not be resolved.");
  }

  const roleDefinitions = [
    { slug: "user", name: "User", description: "Regular customer account", scope: "CUSTOMER" as const, isSuperAdmin: false },
    { slug: "staff", name: "Staff", description: "Store staff account", scope: "ADMIN" as const, isSuperAdmin: false },
    { slug: "admin", name: "Admin", description: "Full administration access", scope: "ADMIN" as const, isSuperAdmin: true },
  ];

  for (const role of roleDefinitions) {
    await prisma.role.upsert({
      where: { slug: role.slug },
      update: {
        name: role.name,
        description: role.description,
        scope: role.scope,
        isSuperAdmin: role.isSuperAdmin,
      },
      create: role,
    });
  }

  const permissionDefinitions = ADMIN_PERMISSION_CATALOG;

  const adminRole = await prisma.role.findUniqueOrThrow({
    where: { slug: "admin" },
    select: { id: true },
  });

  const staffRole = await prisma.role.findUniqueOrThrow({
    where: { slug: "staff" },
    select: { id: true },
  });

  let dashboardPermissionId: string | undefined;

  for (const permissionData of permissionDefinitions) {
    const permission = await prisma.permission.upsert({
      where: {
        resource_action: {
          resource: permissionData.resource,
          action: permissionData.action,
        },
      },
      update: { name: permissionData.name, description: permissionData.description },
      create: permissionData,
      select: { id: true },
    });

    // Coupon management is deliberately granted by the Protected Super Admin
    // through RBAC, rather than inherited by every user of the generic Admin role.
    if (!(permissionData.resource === "coupons" && permissionData.action === "manage")) {
      await prisma.rolePermission.upsert({
        where: {
          roleId_permissionId: {
            roleId: adminRole.id,
            permissionId: permission.id,
          },
        },
        update: {},
        create: {
          roleId: adminRole.id,
          permissionId: permission.id,
        },
      });
    }

    if (
      permissionData.resource === "dashboard" &&
      permissionData.action === "access"
    ) {
      dashboardPermissionId = permission.id;
    }
  }

  if (!dashboardPermissionId) {
    throw new Error("dashboard:access permission was not created");
  }

  // Staff-কে dashboard access দাও।
  await prisma.rolePermission.upsert({
    where: {
      roleId_permissionId: {
        roleId: staffRole.id,
        permissionId: dashboardPermissionId,
      },
    },
    update: {},
    create: {
      roleId: staffRole.id,
      permissionId: dashboardPermissionId,
    },
  });

  // নির্দিষ্ট bootstrap account-কে admin role দাও।
  await prisma.userRole.upsert({
    where: {
      userId_roleId: {
        userId: bootstrapAdminUserId,
        roleId: adminRole.id,
      },
    },
    update: {},
    create: {
      userId: bootstrapAdminUserId,
      roleId: adminRole.id,
    },
  });

  console.log("Bootstrap Admin role assigned.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
