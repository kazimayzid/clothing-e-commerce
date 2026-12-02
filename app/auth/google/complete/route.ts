import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getCustomerOAuthFailure } from "@/lib/google-oauth-flow";

export const runtime = "nodejs";

function signInPath(request: Request, code: string) {
  const source = new URL(request.url).searchParams.get("source");
  const page = source === "signup" ? "/sign-up" : "/sign-in";
  return new URL(`${page}?oauthError=${encodeURIComponent(code)}`, request.url);
}

async function clearSessionAndRedirect(request: Request, code: string) {
  const signOutResponse = await auth.api.signOut({ headers: request.headers, asResponse: true });
  const headers = new Headers(signOutResponse.headers);
  headers.set("location", signInPath(request, code).toString());
  headers.set("cache-control", "no-store");
  return new Response(null, { status: 303, headers });
}

export async function GET(request: Request) {
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) return Response.redirect(signInPath(request, "session"), 303);

  try {
    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: {
        emailVerified: true,
        isActive: true,
        customerProfile: { select: { status: true } },
        roles: { select: { role: { select: { scope: true } } } },
      },
    });
    const scopes = user?.roles.map(({ role }) => role.scope) ?? [];
    const failure = getCustomerOAuthFailure({
      userExists: Boolean(user),
      emailVerified: Boolean(user?.emailVerified),
      isActive: Boolean(user?.isActive),
      customerProfileExists: Boolean(user?.customerProfile),
      scopes,
      status: user?.customerProfile?.status,
    });

    if (failure) return clearSessionAndRedirect(request, failure);
    return Response.redirect(new URL("/account", request.url), 303);
  } catch {
    return clearSessionAndRedirect(request, "google");
  }
}
