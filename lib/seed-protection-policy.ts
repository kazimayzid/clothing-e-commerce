export type ProtectedSuperAdminCandidate = {
  id: string;
  email: string;
  emailVerified: boolean;
};

export const INITIAL_SUPER_ADMIN_CONFIRMATION_PREFIX = "I_CONFIRM_INITIAL_SUPER_ADMIN:";

export function resolveSafeProtectedSuperAdminTarget(input: {
  configuredEmail: string;
  matchingAccounts: readonly ProtectedSuperAdminCandidate[];
  currentlyProtectedUserIds: readonly string[];
  confirmation?: string;
}) {
  const configuredEmail = input.configuredEmail.trim().toLowerCase();
  if (!configuredEmail) {
    throw new Error("INITIAL_ADMIN_EMAIL must identify the intended bootstrap account.");
  }

  if (input.matchingAccounts.length !== 1) {
    throw new Error("INITIAL_ADMIN_EMAIL must resolve to exactly one existing account.");
  }

  const target = input.matchingAccounts[0];
  if (target.email.trim().toLowerCase() !== configuredEmail) {
    throw new Error("The configured bootstrap email did not match the resolved account.");
  }
  if (!target.emailVerified) {
    throw new Error("The bootstrap account email must be verified before protected designation.");
  }

  const protectedIds = input.currentlyProtectedUserIds;
  if (protectedIds.length > 1) {
    throw new Error("Refusing to continue: multiple protected Super Admin accounts already exist.");
  }

  if (protectedIds.length === 1 && protectedIds[0] !== target.id) {
    throw new Error("Refusing to replace the existing protected Super Admin account.");
  }

  if (protectedIds.length === 0) {
    const requiredConfirmation = `${INITIAL_SUPER_ADMIN_CONFIRMATION_PREFIX}${configuredEmail}`;
    if (input.confirmation?.trim() !== requiredConfirmation) {
      throw new Error("First-run setup requires INITIAL_SUPER_ADMIN_CONFIRMATION to explicitly confirm the intended verified account.");
    }
  }

  return target;
}
