
import { betterAuth } from "better-auth";
import { addOAuthServerContext, APIError, createAuthMiddleware, getOAuthState } from "better-auth/api";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { prisma } from "@/lib/prisma";
import { isEmailConfigured, sendTransactionalEmail } from "@/lib/email";
import { createPasswordResetEmail, createVerificationEmail } from "@/lib/email-templates";
import { shouldRejectCustomerSession } from "@/lib/customer-policy";
import { createCustomerProvisioner } from "@/lib/customer-provisioning";
import { getGoogleAccountLinkingOptions, getGoogleOAuthConfig, hasPartialGoogleOAuthConfig } from "@/lib/google-oauth-config";
import { GOOGLE_SIGNUP_INTENT_NAMESPACE, hasValidGoogleSignupIntent, validateGoogleCustomerOAuth } from "@/lib/google-oauth-registration";

const googleOAuth = getGoogleOAuthConfig(process.env);
if (hasPartialGoogleOAuthConfig(process.env)) {
  console.error("Google sign-in is disabled: configure both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.");
}

const provisionCustomerAccount = createCustomerProvisioner({
  getUserScopes: async (userId) => {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { roles: { select: { role: { select: { scope: true } } } } },
    });
    return user?.roles.map(({ role }) => role.scope) ?? null;
  },
  getCustomerRoleId: async () => {
    const role = await prisma.role.findFirst({
      where: { slug: "user", scope: "CUSTOMER" },
      select: { id: true },
    });
    return role?.id ?? null;
  },
  transaction: (work) => prisma.$transaction(async (tx) => work({
    assignCustomerRole: async (userId, roleId) => {
      await tx.userRole.upsert({
        where: { userId_roleId: { userId, roleId } },
        update: {},
        create: { userId, roleId },
      });
    },
    ensureCustomerProfile: async (userId) => {
      await tx.customerProfile.upsert({
        where: { userId },
        update: {},
        create: { userId },
      });
    },
  })),
});

const googleOAuthPolicyStore = {
  findSignupIntent: async (intentId: string, tokenHash: string, now: Date) => {
    const row = await prisma.verification.findUnique({ where: { id: intentId }, select: { identifier: true, value: true, expiresAt: true } });
    return Boolean(row && row.identifier === `${GOOGLE_SIGNUP_INTENT_NAMESPACE}${intentId}` && row.value === tokenHash && row.expiresAt > now);
  },
  consumeSignupIntent: async (intentId: string, tokenHash: string, now: Date) => {
    const consumed = await prisma.verification.deleteMany({
      where: { id: intentId, identifier: `${GOOGLE_SIGNUP_INTENT_NAMESPACE}${intentId}`, value: tokenHash, expiresAt: { gt: now } },
    });
    return consumed.count === 1;
  },
  findCustomerByGoogleSubject: async (subject: string) => {
    const accounts = await prisma.account.findMany({
    where: { providerId: "google", accountId: subject },
    take: 2,
    select: {
      user: {
        select: {
          id: true,
          emailVerified: true,
          isActive: true,
          customerProfile: { select: { status: true, deletedAt: true } },
          roles: { select: { role: { select: { scope: true } } } },
        },
      },
    },
    });
    return accounts.length === 1 ? accounts[0] : null;
  },
  findGoogleAccountOwner: async (subject: string) => {
    const accounts = await prisma.account.findMany({ where: { providerId: "google", accountId: subject }, take: 2, select: { userId: true } });
    return accounts.length === 0 ? null : accounts.length === 1 ? accounts[0].userId : "ambiguous-google-account-owner";
  },
};

function getTrustedGoogleFlow(state: Awaited<ReturnType<typeof getOAuthState>>) {
  const flow = state?.serverContext?.luneCraftGoogleOAuth;
  if (!flow || typeof flow !== "object") return null;
  const data = flow as { mode?: unknown; intentId?: unknown };
  if (data.mode === "SIGN_IN") return { mode: "SIGN_IN" as const };
  if (data.mode === "SIGN_UP" && typeof data.intentId === "string") return { mode: "SIGN_UP" as const, intentId: data.intentId };
  return null;
}

export const auth = betterAuth({
  database: prismaAdapter(prisma, {
    provider: "postgresql",
    transaction: true,
  }),

  emailAndPassword: {
    enabled: true,
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }) => {
      await sendTransactionalEmail(createPasswordResetEmail({ user, url }));
    },
  },

  emailVerification: {
    sendOnSignUp: isEmailConfigured(),
    sendVerificationEmail: async ({ user, url }) => {
      await sendTransactionalEmail(createVerificationEmail({ user, url }));
    },
  },

  ...(googleOAuth ? {
    socialProviders: {
      google: {
        ...googleOAuth,
        requireEmailVerification: true,
        disableImplicitSignUp: true,
      },
    },
  } : {}),

  account: { accountLinking: getGoogleAccountLinkingOptions(Boolean(googleOAuth)) },

  hooks: {
    before: createAuthMiddleware(async (context) => {
      if (context.path !== "/sign-in/social" || context.body?.provider !== "google") return;
      const signupIntent = await hasValidGoogleSignupIntent({
        cookieHeader: context.request?.headers.get("cookie"),
        store: googleOAuthPolicyStore,
      });
      await addOAuthServerContext({
        luneCraftGoogleOAuth: signupIntent
          ? { mode: "SIGN_UP", intentId: signupIntent.intentId }
          : { mode: "SIGN_IN" },
      });
    }),
  },

  user: {
    validateUserInfo: async ({ user, source }, context) => {
      const state = await getOAuthState();
      const result = await validateGoogleCustomerOAuth({
        user,
        source,
        flow: getTrustedGoogleFlow(state),
        cookieHeader: context.request?.headers.get("cookie"),
        requestPath: context.path,
        store: googleOAuthPolicyStore,
      });
      return result ?? undefined;
    },
  },

  databaseHooks: {
    user: {
      create: {
        after: async (user) => {
          await provisionCustomerAccount(user.id);
        },
      },
    },
    session: {
      create: {
        before: async (session) => {
          // A failed post-commit signup hook leaves the credential account available.
          // Retry provisioning before allowing a later session to be created.
          await provisionCustomerAccount(session.userId);
          const user = await prisma.user.findUnique({
            where: { id: session.userId },
            select: {
              isActive: true,
              customerProfile: { select: { status: true } },
              roles: { select: { role: { select: { scope: true } } } },
            },
          });
          const scopes = user?.roles.map(({ role }) => role.scope) ?? [];
          if (shouldRejectCustomerSession({ scopes, status: user?.customerProfile?.status, isActive: user?.isActive })) {
            throw new APIError("FORBIDDEN", {
              message: "This customer account is blocked. Contact support for assistance.",
            });
          }
        },
      },
    },
  },
});
