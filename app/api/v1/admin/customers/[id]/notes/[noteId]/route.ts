import { NextResponse } from "next/server";
import { requireAdminApiPermission } from "@/lib/admin-access";
import { appendAdminAuditLog } from "@/lib/admin-audit";
import { customerOnlyWhere, withCustomerApiErrors } from "@/lib/customer-management";
import { prisma } from "@/lib/prisma";
import { customerNoteSchema } from "@/lib/customer-validation";
import { customerNoteAuditState } from "@/lib/customer-audit";

type Context = { params: Promise<{ id: string; noteId: string }> };
async function getNoteTarget(customerId: string, noteId: string) {
  const customer = await prisma.user.findFirst({
    where: { id: customerId, ...customerOnlyWhere },
    select: { id: true, name: true, email: true },
  });
  if (!customer) return { customer: null, note: null };
  const note = await prisma.customerNote.findFirst({
    where: { id: noteId, customerId },
    select: { id: true, content: true, createdAt: true, updatedAt: true },
  });
  return { customer, note };
}

async function updateCustomerNote(request: Request, { params }: Context) {
  const authorization = await requireAdminApiPermission("customers:notes");
  if ("response" in authorization) return authorization.response;
  const parsed = customerNoteSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Note content must contain 1 to 5000 characters.", fields: parsed.error.flatten().fieldErrors }, { status: 400 });
  const { id, noteId } = await params;
  const { customer, note } = await getNoteTarget(id, noteId);
  if (!customer || !note) return NextResponse.json({ error: "Customer note not found." }, { status: 404 });
  const updated = await prisma.$transaction(async (tx) => {
    const result = await tx.customerNote.update({ where: { id: noteId }, data: { content: parsed.data.content }, select: { id: true, content: true, createdAt: true, updatedAt: true } });
    await appendAdminAuditLog(tx, {
      actor: authorization.context,
      request,
      action: "customers.note_updated",
      category: "CUSTOMER",
      riskLevel: "MEDIUM",
      description: `Updated an internal note for customer ${customer.name}.`,
      targetType: "CUSTOMER",
      targetId: id,
      targetName: customer.name,
      targetEmail: customer.email,
      beforeState: customerNoteAuditState({ id: note.id, customerId: id, content: note.content }),
      afterState: customerNoteAuditState({ id: result.id, customerId: id, content: result.content }),
      changedFields: ["note_content"],
    });
    return result;
  });
  return NextResponse.json({ note: { ...updated, createdAt: updated.createdAt.toISOString(), updatedAt: updated.updatedAt.toISOString() } });
}

async function deleteCustomerNote(request: Request, { params }: Context) {
  const authorization = await requireAdminApiPermission("customers:notes");
  if ("response" in authorization) return authorization.response;
  const { id, noteId } = await params;
  const { customer, note } = await getNoteTarget(id, noteId);
  if (!customer || !note) return NextResponse.json({ error: "Customer note not found." }, { status: 404 });
  await prisma.$transaction(async (tx) => {
    await tx.customerNote.delete({ where: { id: noteId } });
    await appendAdminAuditLog(tx, {
      actor: authorization.context,
      request,
      action: "customers.note_deleted",
      category: "CUSTOMER",
      riskLevel: "MEDIUM",
      description: `Deleted an internal note for customer ${customer.name}.`,
      targetType: "CUSTOMER",
      targetId: id,
      targetName: customer.name,
      targetEmail: customer.email,
      beforeState: customerNoteAuditState({ id: note.id, customerId: id, content: note.content }),
      changedFields: ["note_deleted"],
    });
  });
  return NextResponse.json({ success: true });
}

export const PATCH = withCustomerApiErrors(updateCustomerNote);
export const DELETE = withCustomerApiErrors(deleteCustomerNote);
