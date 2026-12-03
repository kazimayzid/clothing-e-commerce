import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getGoogleOAuthConfig } from "@/lib/google-oauth-config";
import {
  createGoogleSignupIntent,
  GOOGLE_SIGNUP_INTENT_COOKIE,
  GOOGLE_SIGNUP_INTENT_NAMESPACE,
  hashGoogleSignupIntent,
  parseGoogleSignupIntentCookie,
} from "@/lib/google-oauth-registration";

export const runtime = "nodejs";

const noStore = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };

function isSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  return Boolean(origin && origin === new URL(request.url).origin);
}

function setIntentCookie(response: NextResponse, value: string, maxAge: number) {
  response.cookies.set(GOOGLE_SIGNUP_INTENT_COOKIE, value, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge,
  });
}

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "This registration request must come from this website." }, { status: 403, headers: noStore });
  if (!getGoogleOAuthConfig(process.env)) return NextResponse.json({ error: "Google registration is not configured." }, { status: 503, headers: noStore });

  const intent = createGoogleSignupIntent();
  try {
    const previous = parseGoogleSignupIntentCookie(request.headers.get("cookie"));
    if (previous) {
      await prisma.verification.deleteMany({
        where: {
          id: previous.id,
          identifier: `${GOOGLE_SIGNUP_INTENT_NAMESPACE}${previous.id}`,
          value: hashGoogleSignupIntent(previous.token),
        },
      });
    }
    await prisma.verification.deleteMany({
      where: { identifier: { startsWith: GOOGLE_SIGNUP_INTENT_NAMESPACE }, expiresAt: { lte: new Date() } },
    });
    await prisma.verification.create({
      data: {
        id: intent.id,
        identifier: intent.identifier,
        value: intent.tokenHash,
        expiresAt: intent.expiresAt,
      },
    });
    const response = NextResponse.json({ ready: true }, { headers: noStore });
    setIntentCookie(response, intent.token, Math.floor((intent.expiresAt.getTime() - Date.now()) / 1000));
    return response;
  } catch {
    return NextResponse.json({ error: "Google registration could not be started. Please try again." }, { status: 503, headers: noStore });
  }
}

export async function DELETE(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "This registration request must come from this website." }, { status: 403, headers: noStore });

  const parsed = parseGoogleSignupIntentCookie(request.headers.get("cookie"));
  if (parsed) {
    try {
      await prisma.verification.deleteMany({
        where: {
          id: parsed.id,
          identifier: `${GOOGLE_SIGNUP_INTENT_NAMESPACE}${parsed.id}`,
          value: hashGoogleSignupIntent(parsed.token),
        },
      });
    } catch {
      return NextResponse.json({ error: "The previous Google registration attempt could not be cleared. Please retry." }, { status: 503, headers: noStore });
    }
  }

  const response = NextResponse.json({ cleared: true }, { headers: noStore });
  setIntentCookie(response, "", 0);
  return response;
}
