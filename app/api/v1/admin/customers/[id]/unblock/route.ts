import { NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma/client";
import { requireAdminApiPermission } from "@/lib/admin-access";
import { appendAdminAuditLog } from "@/lib/admin-audit";
import { customerOnlyWhere, withCustomerApiErrors } from "@/lib/customer-management";
import { prisma } from "@/lib/prisma";

type Context = { params: Promise<{ id: string }> };

async function unblockCustomer(request: Request, { params }: Context) {
  const authorization = await requireAdminApiPermission("customers:block");
  if ("response" in authorization) return authorization.response;
  const { id } = await params;
  const customer = await prisma.user.findFirst({
    where: { id, ...customerOnlyWhere },
    select: { id: true, name: true, email: true, customerProfile: { select: { status: true, blockedAt: true, blockReason: true } } },
  });
  if (!customer) return NextResponse.json({ error: "Customer not found." }, { status: 404 });
  const profileBefore = customer.customerProfile;
  if (profileBefore?.status !== "BLOCKED") return NextResponse.json({ error: profileBefore?.status === "DELETED" ? "Deleted customer accounts cannot be reactivated." : "This customer is not blocked." }, { status: 409 });

  const changed = await prisma.$transaction(async (tx) => {
    const stillCustomerOnly = await tx.user.findFirst({ where: { id, ...customerOnlyWhere }, select: { id: true } });
    if (!stillCustomerOnly) return false;
    const updated = await tx.customerProfile.updateMany({
      where: { userId: id, status: "BLOCKED" },
      data: { status: "ACTIVE", blockedAt: null, blockedById: null, blockReason: null },
    });
    if (updated.count !== 1) return false;
    await appendAdminAuditLog(tx, {
      actor: authorization.context,
      request,
      action: "customers.unblocked",
      category: "CUSTOMER",
      riskLevel: "MEDIUM",
      description: `Unblocked customer ${customer.name}.`,
      targetType: "CUSTOMER",
      targetId: id,
      targetName: customer.name,
      targetEmail: customer.email,
      beforeState: { status: profileBefore.status, blockedAt: profileBefore.blockedAt, blockReason: profileBefore.blockReason },
      afterState: { status: "ACTIVE", blockedAt: null, blockedById: null, blockReason: null },
      changedFields: ["status", "blockedAt", "blockedById", "blockReason"],
    });
    return true;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  if (!changed) return NextResponse.json({ error: "This account is no longer eligible for unblocking." }, { status: 409 });
  return NextResponse.json({ success: true });
}

export const POST = withCustomerApiErrors(unblockCustomer);
