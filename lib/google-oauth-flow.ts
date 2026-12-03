export function getGoogleAuthorizationUrl(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export function acquireOAuthRequest(lock: { current: boolean }) {
  if (lock.current) return false;
  lock.current = true;
  return true;
}

const customerOAuthMessages: Record<string, string> = {
  access_denied: "Google sign-in was cancelled. You can try again or use email and password.",
  user_cancelled: "Google sign-in was cancelled. You can try again or use email and password.",
  email_not_verified: "Verify your Google email address before continuing.",
  account_not_linked: "This Google account is not linked. Sign in with your existing method, then link Google from Account settings.",
  oauth_link_error: "This Google account could not be linked. Sign in with your existing method, then link Google from Account settings.",
  inactive: "This account is inactive. Contact support for help.",
  blocked: "This customer account is blocked. Contact support for help.",
  deleted: "This customer account was permanently deleted and can no longer be used.",
  admin: "Admin and Staff accounts cannot sign in through customer authentication.",
  not_customer: "This account is not eligible for customer sign-in.",
  session: "Google sign-in could not create a session. Please try again.",
  provisioning: "Customer account setup could not be completed. Please try again or contact support.",
  google: "Google sign-in could not be completed. Please try again or use email and password.",
};

export function getCustomerOAuthErrorMessage(code: string | null | undefined) {
  if (!code) return null;
  return customerOAuthMessages[code.toLowerCase()] ?? customerOAuthMessages.google;
}

export function getCustomerOAuthFailure(input: {
  userExists: boolean;
  emailVerified: boolean;
  isActive: boolean;
  customerProfileExists: boolean;
  scopes: readonly ("ADMIN" | "CUSTOMER")[];
  status: "ACTIVE" | "BLOCKED" | "DELETED" | null | undefined;
}) {
  if (!input.userExists) return "not_customer" as const;
  if (input.status === "DELETED") return "deleted" as const;
  if (!input.emailVerified) return "email_not_verified" as const;
  if (!input.isActive) return "inactive" as const;
  if (input.scopes.includes("ADMIN")) return "admin" as const;
  if (!input.scopes.includes("CUSTOMER")) return "not_customer" as const;
  if (!input.customerProfileExists) return "provisioning" as const;
  if (input.status === "BLOCKED") return "blocked" as const;
  return null;
}
