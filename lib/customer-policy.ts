export type CustomerRoleScope = "ADMIN" | "CUSTOMER";

export function isCustomerOnlyAccount(scopes: readonly CustomerRoleScope[]) {
  return scopes.includes("CUSTOMER") && !scopes.includes("ADMIN");
}

export function isCustomerBlocked(status: "ACTIVE" | "BLOCKED" | "DELETED" | null | undefined) {
  return status === "BLOCKED";
}

export function isCustomerDeleted(status: "ACTIVE" | "BLOCKED" | "DELETED" | null | undefined) {
  return status === "DELETED";
}

export function shouldRejectCustomerSession(input: {
  scopes: readonly CustomerRoleScope[];
  status: "ACTIVE" | "BLOCKED" | "DELETED" | null | undefined;
  isActive?: boolean;
}) {
  return isCustomerOnlyAccount(input.scopes) && (input.isActive === false || isCustomerBlocked(input.status) || isCustomerDeleted(input.status));
}

export function canUseCustomerAccount(input: {
  isActive: boolean;
  scopes: readonly CustomerRoleScope[];
  status: "ACTIVE" | "BLOCKED" | "DELETED" | null | undefined;
}) {
  return input.isActive && isCustomerOnlyAccount(input.scopes) && !isCustomerBlocked(input.status) && !isCustomerDeleted(input.status);
}

export async function revokeAndAuditCustomerSessions(
  revokeSessions: () => Promise<number>,
  writeAudit: (revokedCount: number) => Promise<void>,
) {
  const revokedCount = await revokeSessions();
  await writeAudit(revokedCount);
  return revokedCount;
}
