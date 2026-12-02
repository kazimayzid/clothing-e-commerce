export type GoogleOAuthConfig = { clientId: string; clientSecret: string };

export function getGoogleOAuthConfig(environment: Record<string, string | undefined>): GoogleOAuthConfig | null {
  const clientId = environment.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = environment.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

export function hasPartialGoogleOAuthConfig(environment: Record<string, string | undefined>) {
  return Boolean(environment.GOOGLE_CLIENT_ID?.trim()) !== Boolean(environment.GOOGLE_CLIENT_SECRET?.trim());
}

export function getGoogleAccountLinkingOptions(googleConfigured: boolean) {
  return {
    enabled: true,
    ...(googleConfigured ? { trustedProviders: ["google"] } : {}),
    disableImplicitLinking: true,
    requireLocalEmailVerified: true,
    allowDifferentEmails: false,
  } as const;
}
