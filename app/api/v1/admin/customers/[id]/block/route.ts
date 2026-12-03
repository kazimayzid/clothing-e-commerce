import { NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma/client";
import { requireAdminApiPermission } from "@/lib/admin-access";
import { appendAdminAuditLog } from "@/lib/admin-audit";
import { customerOnlyWhere, withCustomerApiErrors } from "@/lib/customer-management";
import { prisma } from "@/lib/prisma";
import { customerBlockSchema } from "@/lib/customer-validation";
import { revokeAndAuditCustomerSessions } from "@/lib/customer-policy";

type Context = { params: Promise<{ id: string }> };
async function blockCustomer(request: Request, { params }: Context) {
  const authorization = await requireAdminApiPermission("customers:block");
  if ("response" in authorization) return authorization.response;
  const parsed = customerBlockSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Provide a block reason between 10 and 500 characters.", fields: parsed.error.flatten().fieldErrors }, { status: 400 });
  const { id } = await params;
  const customer = await prisma.user.findFirst({
    where: { id, ...customerOnlyWhere },
    select: { id: true, name: true, email: true, customerProfile: { select: { status: true, phone: true, blockedAt: true, blockReason: true } } },
  });
  if (!customer) return NextResponse.json({ error: "Customer not found." }, { status: 404 });
  if (customer.customerProfile?.status === "DELETED") return NextResponse.json({ error: "Deleted customer accounts cannot be blocked or reactivated." }, { status: 409 });
  if (customer.customerProfile?.status === "BLOCKED") return NextResponse.json({ error: "This customer is already blocked." }, { status: 409 });

  const blockedAt = new Date();
  const result = await prisma.$transaction(async (tx) => {
    const stillCustomerOnly = await tx.user.findFirst({ where: { id, ...customerOnlyWhere, customerProfile: { is: { status: { not: "DELETED" } } } }, select: { id: true } });
    if (!stillCustomerOnly) return null;
    const profile = await tx.customerProfile.upsert({
      where: { userId: id },
      update: { status: "BLOCKED", blockedAt, blockedById: authorization.context.userId, blockReason: parsed.data.reason },
      create: { userId: id, status: "BLOCKED", blockedAt, blockedById: authorization.context.userId, blockReason: parsed.data.reason },
      select: { status: true, blockedAt: true, blockReason: true },
    });
    const sessionsRevoked = await revokeAndAuditCustomerSessions(
      async () => (await tx.session.deleteMany({ where: { userId: id } })).count,
      async (revokedCount) => {
        await appendAdminAuditLog(tx, {
          actor: authorization.context,
          request,
          action: "customers.blocked",
          category: "CUSTOMER",
          riskLevel: "HIGH",
          description: `Blocked customer ${customer.name}; existing sessions were revoked.`,
          targetType: "CUSTOMER",
          targetId: id,
          targetName: customer.name,
          targetEmail: customer.email,
          beforeState: { status: customer.customerProfile?.status ?? "ACTIVE", blockReason: null },
          afterState: { status: profile.status, blockedAt: profile.blockedAt, blockReason: profile.blockReason, sessionsRevoked: revokedCount },
          changedFields: ["status", "blockedAt", "blockedById", "blockReason", "sessions"],
        });
      },
    );
    return { sessionsRevoked, blockedAt: profile.blockedAt?.toISOString() ?? blockedAt.toISOString() };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  if (!result) return NextResponse.json({ error: "This account is no longer eligible for customer blocking." }, { status: 409 });
  return NextResponse.json({ success: true, ...result });
}

export const POST = withCustomerApiErrors(blockCustomer);
