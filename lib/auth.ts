
import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { prisma } from "@/lib/prisma";
import { isEmailConfigured, sendTransactionalEmail } from "@/lib/email";
import { createPasswordResetEmail, createVerificationEmail } from "@/lib/email-templates";
import { shouldRejectCustomerSession } from "@/lib/customer-policy";
import { createCustomerProvisioner } from "@/lib/customer-provisioning";
import { getGoogleOAuthConfig, hasPartialGoogleOAuthConfig } from "@/lib/google-oauth-config";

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
      },
    },
  } : {}),

  account: {
    accountLinking: {
      enabled: true,
      ...(googleOAuth ? { trustedProviders: ["google"] } : {}),
      disableImplicitLinking: true,
      requireLocalEmailVerified: true,
      allowDifferentEmails: false,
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
              customerProfile: { select: { status: true } },
              roles: { select: { role: { select: { scope: true } } } },
            },
          });
          const scopes = user?.roles.map(({ role }) => role.scope) ?? [];
          if (shouldRejectCustomerSession({ scopes, status: user?.customerProfile?.status })) {
            throw new APIError("FORBIDDEN", {
              message: "This customer account is blocked. Contact support for assistance.",
            });
          }
        },
      },
    },
  },
});
