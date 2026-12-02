export type CustomerRoleScope = "ADMIN" | "CUSTOMER";

export function isCustomerOnlyAccount(scopes: readonly CustomerRoleScope[]) {
  return scopes.includes("CUSTOMER") && !scopes.includes("ADMIN");
}

export function isCustomerBlocked(status: "ACTIVE" | "BLOCKED" | null | undefined) {
  return status === "BLOCKED";
}

export function shouldRejectCustomerSession(input: {
  scopes: readonly CustomerRoleScope[];
  status: "ACTIVE" | "BLOCKED" | null | undefined;
  isActive?: boolean;
}) {
  return isCustomerOnlyAccount(input.scopes) && (input.isActive === false || isCustomerBlocked(input.status));
}

export function canUseCustomerAccount(input: {
  isActive: boolean;
  scopes: readonly CustomerRoleScope[];
  status: "ACTIVE" | "BLOCKED" | null | undefined;
}) {
  return input.isActive && isCustomerOnlyAccount(input.scopes) && !isCustomerBlocked(input.status);
}

export async function revokeAndAuditCustomerSessions(
  revokeSessions: () => Promise<number>,
  writeAudit: (revokedCount: number) => Promise<void>,
) {
  const revokedCount = await revokeSessions();
  await writeAudit(revokedCount);
  return revokedCount;
}
