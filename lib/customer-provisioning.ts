export type CustomerProvisioningOperations = {
  getUserScopes(userId: string): Promise<readonly ("ADMIN" | "CUSTOMER")[] | null>;
  getCustomerRoleId(): Promise<string | null>;
  transaction<T>(work: (tx: {
    assignCustomerRole(userId: string, roleId: string): Promise<void>;
    ensureCustomerProfile(userId: string): Promise<void>;
  }) => Promise<T>): Promise<T>;
};

export function createCustomerProvisioner(operations: CustomerProvisioningOperations) {
  return async function provisionCustomerAccount(userId: string): Promise<"PROVISIONED" | "ADMIN" | "NOT_VISIBLE"> {
    const scopes = await operations.getUserScopes(userId);
    // During Better Auth signup, the user may not be visible until its transaction commits.
    if (scopes === null) return "NOT_VISIBLE";
    if (scopes.includes("ADMIN")) return "ADMIN";

    const roleId = await operations.getCustomerRoleId();
    if (!roleId) throw new Error('The "user" role is missing. Run the Prisma seed first.');

    await operations.transaction(async (tx) => {
      await tx.assignCustomerRole(userId, roleId);
      await tx.ensureCustomerProfile(userId);
    });
    return "PROVISIONED";
  };
}
