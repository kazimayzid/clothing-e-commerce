import { createHash, randomBytes, randomUUID } from "node:crypto";

export const GOOGLE_SIGNUP_INTENT_COOKIE = "lc_google_signup_intent";
export const GOOGLE_SIGNUP_INTENT_TTL_SECONDS = 5 * 60;
export const GOOGLE_SIGNUP_INTENT_NAMESPACE = "lune:google-signup:";

export type GoogleOAuthAction = "sign-in" | "create-user" | "link-account";
export type GoogleOAuthFlow = { mode: "SIGN_IN" } | { mode: "SIGN_UP"; intentId: string };

export type GoogleCustomerIdentity = {
  user: {
    id: string;
    emailVerified: boolean;
    isActive: boolean;
    customerProfile: { status: "ACTIVE" | "BLOCKED" | "DELETED"; deletedAt: Date | null } | null;
    roles: { role: { scope: "ADMIN" | "CUSTOMER" } }[];
  };
};

export type GoogleOAuthPolicyStore = {
  findSignupIntent(intentId: string, tokenHash: string, now: Date): Promise<boolean>;
  consumeSignupIntent(intentId: string, tokenHash: string, now: Date): Promise<boolean>;
  findCustomerByGoogleSubject(subject: string): Promise<GoogleCustomerIdentity | null>;
  findGoogleAccountOwner(subject: string): Promise<string | null>;
};

export function createGoogleSignupIntent() {
  const id = randomUUID();
  const secret = randomBytes(32).toString("base64url");
  const token = `${id}.${secret}`;
  const tokenHash = hashGoogleSignupIntent(token);
  return {
    id,
    token,
    tokenHash,
    identifier: `${GOOGLE_SIGNUP_INTENT_NAMESPACE}${id}`,
    expiresAt: new Date(Date.now() + GOOGLE_SIGNUP_INTENT_TTL_SECONDS * 1000),
  };
}

export function hashGoogleSignupIntent(token: string) {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function parseGoogleSignupIntentCookie(cookieHeader: string | null | undefined) {
  if (!cookieHeader) return null;
  const item = cookieHeader.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${GOOGLE_SIGNUP_INTENT_COOKIE}=`));
  if (!item) return null;
  const token = item.slice(GOOGLE_SIGNUP_INTENT_COOKIE.length + 1);
  const match = /^([0-9a-f-]{36})\.([A-Za-z0-9_-]{43})$/i.exec(token);
  return match ? { id: match[1], token } : null;
}

export async function hasValidGoogleSignupIntent(input: {
  cookieHeader: string | null | undefined;
  store: GoogleOAuthPolicyStore;
  now?: Date;
}) {
  const parsed = parseGoogleSignupIntentCookie(input.cookieHeader);
  if (!parsed) return null;
  const tokenHash = hashGoogleSignupIntent(parsed.token);
  const valid = await input.store.findSignupIntent(parsed.id, tokenHash, input.now ?? new Date());
  return valid ? { intentId: parsed.id, tokenHash } : null;
}

export async function validateGoogleCustomerOAuth(input: {
  user: { id?: unknown; emailVerified?: unknown };
  source: { action: GoogleOAuthAction; method: string; oauth?: { providerId?: string; profile?: Record<string, unknown> } };
  flow: GoogleOAuthFlow | null;
  cookieHeader: string | null | undefined;
  requestPath: string;
  store: GoogleOAuthPolicyStore;
  now?: Date;
}) {
  const { source } = input;
  if (source.method !== "oauth" || source.oauth?.providerId !== "google") return null;

  const profile = source.oauth.profile;
  if (!profile) return { error: "google_identity_invalid", errorDescription: "Google could not verify this account." };
  if (profile.email_verified !== true) return { error: "google_identity_invalid", errorDescription: "Verify your Google email address before continuing." };
  const subject = typeof profile?.sub === "string" && profile.sub.trim() ? profile.sub : null;
  if (!subject) return { error: "google_identity_invalid", errorDescription: "Google could not verify this account." };

  if (source.action === "sign-in") {
    if (input.flow?.mode === "SIGN_UP") {
      return { error: "google_oauth_flow_mismatch", errorDescription: "Restart Google sign-in from the correct page." };
    }
    const identity = await input.store.findCustomerByGoogleSubject(subject);
    const scopes = identity?.user.roles.map(({ role }) => role.scope) ?? [];
    if (
      !identity || identity.user.id !== input.user.id ||
      !identity.user.emailVerified || !identity.user.isActive ||
      !identity.user.customerProfile || identity.user.customerProfile.deletedAt ||
      identity.user.customerProfile.status !== "ACTIVE" ||
      scopes.length !== 1 || scopes[0] !== "CUSTOMER"
    ) {
      return { error: "google_customer_sign_in_not_allowed", errorDescription: "No active customer account is linked to this Google identity. Please sign up or use your existing sign-in method." };
    }
    return null;
  }

  if (source.action === "create-user") {
    if (input.flow?.mode !== "SIGN_UP" || !input.flow.intentId || input.user.emailVerified !== true) {
      return { error: "google_signup_intent_required", errorDescription: "Start Google registration from the Sign up page and try again." };
    }
    const parsed = parseGoogleSignupIntentCookie(input.cookieHeader);
    if (!parsed || parsed.id !== input.flow.intentId) {
      return { error: "google_signup_intent_invalid", errorDescription: "Your registration attempt expired. Start again from the Sign up page." };
    }
    const tokenHash = hashGoogleSignupIntent(parsed.token);
    const consumed = await input.store.consumeSignupIntent(parsed.id, tokenHash, input.now ?? new Date());
    if (!consumed) {
      return { error: "google_signup_intent_invalid", errorDescription: "Your registration attempt expired or was already used. Start again from the Sign up page." };
    }
    return null;
  }

  if (source.action === "link-account") {
    const explicitCallbackLink = input.flow === null && input.requestPath === "/callback/:id";
    const explicitDirectLink = input.requestPath === "/link-social";
    if (!explicitCallbackLink && !explicitDirectLink) {
      return { error: "google_account_link_not_allowed", errorDescription: "Sign in first, then link Google from your account settings." };
    }
    if (profile.email_verified !== true) {
      return { error: "google_account_link_not_allowed", errorDescription: "Verify the Google email before linking this account." };
    }
    const ownerId = await input.store.findGoogleAccountOwner(subject);
    if (ownerId && ownerId !== input.user.id) {
      return { error: "google_account_link_not_allowed", errorDescription: "This Google identity is already linked to another account." };
    }
    return null;
  }

  return { error: "google_oauth_action_not_allowed", errorDescription: "This Google authentication action is not allowed." };
}
