import { NextResponse } from "next/server";
import { requireAdminApiPermission } from "@/lib/admin-access";
import { appendAdminAuditLog } from "@/lib/admin-audit";
import { customerOnlyWhere, withCustomerApiErrors } from "@/lib/customer-management";
import { prisma } from "@/lib/prisma";
import { customerNoteSchema } from "@/lib/customer-validation";
import { customerNoteAuditState } from "@/lib/customer-audit";

type Context = { params: Promise<{ id: string }> };
async function getCustomerNotes(_request: Request, { params }: Context) {
  const authorization = await requireAdminApiPermission("customers:notes");
  if ("response" in authorization) return authorization.response;
  const { id } = await params;
  const customer = await prisma.user.findFirst({ where: { id, ...customerOnlyWhere }, select: { id: true } });
  if (!customer) return NextResponse.json({ error: "Customer not found." }, { status: 404 });
  const notes = await prisma.customerNote.findMany({
    where: { customerId: id },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: { id: true, content: true, createdAt: true, updatedAt: true, createdBy: { select: { id: true, name: true } } },
  });
  return NextResponse.json({ notes: notes.map((note) => ({ ...note, createdAt: note.createdAt.toISOString(), updatedAt: note.updatedAt.toISOString() })) }, { headers: { "Cache-Control": "private, no-store" } });
}

async function createCustomerNote(request: Request, { params }: Context) {
  const authorization = await requireAdminApiPermission("customers:notes");
  if ("response" in authorization) return authorization.response;
  const parsed = customerNoteSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Note content must contain 1 to 5000 characters.", fields: parsed.error.flatten().fieldErrors }, { status: 400 });
  const { id } = await params;
  const customer = await prisma.user.findFirst({ where: { id, ...customerOnlyWhere }, select: { id: true, name: true, email: true } });
  if (!customer) return NextResponse.json({ error: "Customer not found." }, { status: 404 });

  const note = await prisma.$transaction(async (tx) => {
    const created = await tx.customerNote.create({
      data: { customerId: id, content: parsed.data.content, createdById: authorization.context.userId },
      select: { id: true, content: true, createdAt: true, updatedAt: true, createdBy: { select: { id: true, name: true } } },
    });
    await appendAdminAuditLog(tx, {
      actor: authorization.context,
      request,
      action: "customers.note_created",
      category: "CUSTOMER",
      riskLevel: "MEDIUM",
      description: `Added an internal note for customer ${customer.name}.`,
      targetType: "CUSTOMER",
      targetId: id,
      targetName: customer.name,
      targetEmail: customer.email,
      afterState: customerNoteAuditState({ id: created.id, customerId: id, content: created.content }),
      changedFields: ["note_created"],
    });
    return created;
  });
  return NextResponse.json({ note: { ...note, createdAt: note.createdAt.toISOString(), updatedAt: note.updatedAt.toISOString() } }, { status: 201 });
}

export const GET = withCustomerApiErrors(getCustomerNotes);
export const POST = withCustomerApiErrors(createCustomerNote);
