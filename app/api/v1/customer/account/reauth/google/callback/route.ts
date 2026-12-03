import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { hashOpaqueValue } from "@/lib/customer-deletion-reauth";

export const runtime = "nodejs";
const noStore = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };

function getRedirectBase(request: Request) {
  const configured = process.env.BETTER_AUTH_URL?.trim();
  return new URL(configured || request.url).origin;
}

function failedRedirect(request: Request) {
  const target = new URL("/account/profile", getRedirectBase(request));
  target.searchParams.set("deletionReauth", "failed");
  return NextResponse.redirect(target, { status: 303, headers: noStore });
}

export async function GET(request: Request) {
  const state = new URL(request.url).searchParams.get("state");
  if (!state || !/^[A-Za-z0-9_-]{40,64}$/.test(state)) return failedRedirect(request);

  try {
    const session = await auth.api.getSession({ headers: request.headers });
    if (!session) return failedRedirect(request);
    const stateHash = hashOpaqueValue(state);
    const challenge = await prisma.customerAccountDeletionChallenge.findUnique({ where: { stateHash }, select: { id: true, userId: true, sessionId: true } });
    if (challenge && challenge.userId === session.user.id && challenge.sessionId === session.session.id) {
      await prisma.customerAccountDeletionChallenge.deleteMany({ where: { id: challenge.id, stateHash, userId: session.user.id, sessionId: session.session.id } });
    }
  } catch {
    // Never log OAuth codes, tokens, or provider response values.
  }
  return failedRedirect(request);
}
