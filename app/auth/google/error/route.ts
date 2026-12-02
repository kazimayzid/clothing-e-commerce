function safeErrorCode(providerCode: string | null) {
  switch (providerCode?.toLowerCase()) {
    case "access_denied":
    case "user_cancelled":
      return "access_denied";
    case "email_not_verified":
      return "email_not_verified";
    case "account_not_linked":
    case "oauth_link_error":
      return "account_not_linked";
    default:
      return "google";
  }
}

export function GET(request: Request) {
  const url = new URL(request.url);
  const source = url.searchParams.get("source") === "signup" ? "signup" : "signin";
  const page = source === "signup" ? "/sign-up" : "/sign-in";
  const safeCode = safeErrorCode(url.searchParams.get("error"));
  const redirectUrl = new URL(`${page}?oauthError=${safeCode}`, request.url);
  return Response.redirect(redirectUrl, 303);
}
