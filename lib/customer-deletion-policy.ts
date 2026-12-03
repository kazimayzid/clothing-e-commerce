import { createHash } from "node:crypto";

export function canDeleteCustomerAccount(input: {
  isActive: boolean;
  isProtectedSuperAdmin: boolean;
  scopes: readonly ("ADMIN" | "CUSTOMER")[];
  customerStatus: "ACTIVE" | "BLOCKED" | "DELETED" | null;
}) {
  return input.isActive
    && !input.isProtectedSuperAdmin
    && input.scopes.includes("CUSTOMER")
    && !input.scopes.includes("ADMIN")
    && input.customerStatus !== null
    && input.customerStatus !== "DELETED";
}

export function createCustomerTombstoneIdentity(userId: string) {
  const stableSuffix = createHash("sha256").update(userId).digest("hex");
  return {
    name: "Deleted Customer",
    email: `deleted-${stableSuffix}@deleted.invalid`,
    emailVerified: false,
    image: null,
    isActive: false,
  } as const;
}
