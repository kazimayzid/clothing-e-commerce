import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { CartServiceError } from "@/lib/customer-cart";

export class CustomerAddressError extends CartServiceError {
  constructor(status: number, code: string, message: string) { super(status, code, message); }
}

async function serializable<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await prisma.$transaction(work, { isolationLevel: "Serializable", maxWait: 5000, timeout: 10000 });
    } catch (error) {
      const retryable = error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2034" || error.code === "P2002");
      if (!retryable || attempt === 2) throw error;
    }
  }
  throw new CustomerAddressError(409, "ADDRESS_CONFLICT", "Your addresses changed while saving. Refresh and try again.");
}

export async function listCustomerAddresses(userId: string) {
  return prisma.customerAddress.findMany({ where: { userId }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] });
}

export async function createCustomerAddress(userId: string, input: Omit<Prisma.CustomerAddressUncheckedCreateInput, "userId">) {
  return serializable(async (tx) => {
    const existingCount = await tx.customerAddress.count({ where: { userId } });
    const makeDefault = input.isDefault ?? existingCount === 0;
    if (makeDefault) await tx.customerAddress.updateMany({ where: { userId, isDefault: true }, data: { isDefault: false } });
    return tx.customerAddress.create({ data: { ...input, userId, isDefault: makeDefault } });
  });
}

export async function updateCustomerAddress(userId: string, addressId: string, input: Prisma.CustomerAddressUpdateManyMutationInput) {
  return serializable(async (tx) => {
    const current = await tx.customerAddress.findFirst({ where: { id: addressId, userId }, select: { id: true } });
    if (!current) throw new CustomerAddressError(404, "ADDRESS_NOT_FOUND", "Saved address not found.");
    if (input.isDefault === true) await tx.customerAddress.updateMany({ where: { userId, isDefault: true }, data: { isDefault: false } });
    await tx.customerAddress.updateMany({ where: { id: addressId, userId }, data: input });
    return tx.customerAddress.findFirstOrThrow({ where: { id: addressId, userId } });
  });
}

export async function setDefaultCustomerAddress(userId: string, addressId: string) {
  return serializable(async (tx) => {
    const address = await tx.customerAddress.findFirst({ where: { id: addressId, userId }, select: { id: true } });
    if (!address) throw new CustomerAddressError(404, "ADDRESS_NOT_FOUND", "Saved address not found.");
    await tx.customerAddress.updateMany({ where: { userId, isDefault: true }, data: { isDefault: false } });
    return tx.customerAddress.update({ where: { id: addressId }, data: { isDefault: true } });
  });
}

export async function deleteCustomerAddress(userId: string, addressId: string) {
  return serializable(async (tx) => {
    const address = await tx.customerAddress.findFirst({ where: { id: addressId, userId }, select: { id: true, isDefault: true } });
    if (!address) throw new CustomerAddressError(404, "ADDRESS_NOT_FOUND", "Saved address not found.");
    await tx.customerAddress.delete({ where: { id: addressId } });
    if (address.isDefault) {
      const next = await tx.customerAddress.findFirst({ where: { userId }, orderBy: { createdAt: "asc" }, select: { id: true } });
      if (next) await tx.customerAddress.update({ where: { id: next.id }, data: { isDefault: true } });
    }
    return { deleted: true };
  });
}
