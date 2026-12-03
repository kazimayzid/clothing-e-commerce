import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { requireCustomerCartAccess } from "@/lib/cart-api";
import { CUSTOMER_DELETION_PROOF_TTL_MS, hashOpaqueValue, randomOpaqueValue, serializeDeletionProofCookie, verifyCurrentPasswordSafely } from "@/lib/customer-deletion-reauth";

export const runtime = "nodejs";
const noStore = { "Cache-Control": "private, no-store" };
const bodySchema = z.object({ password: z.string().min(1).max(1024) });

function isSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  return Boolean(origin && origin === new URL(request.url).origin);
}

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "This account request must come from this website." }, { status: 403, headers: noStore });
  const access = await requireCustomerCartAccess(request);
  if (!access.ok) return access.response;
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session || session.user.id !== access.userId) return NextResponse.json({ error: "Sign in again before continuing." }, { status: 401, headers: noStore });
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Enter your current password to continue." }, { status: 400, headers: noStore });

  const credential = await prisma.account.findFirst({ where: { userId: access.userId, providerId: "credential" }, select: { id: true } });
  if (!credential) return NextResponse.json({ error: "This account does not have an email and password sign-in method." }, { status: 409, headers: noStore });
  const passwordVerified = await verifyCurrentPasswordSafely(() => auth.api.verifyPassword({ headers: request.headers, body: { password: parsed.data.password } }));
  if (!passwordVerified) {
    return NextResponse.json({ error: "The password could not be verified. Check it and try again." }, { status: 401, headers: noStore });
  }

  const now = new Date();
  const rawProof = randomOpaqueValue();
  const tokenHash = hashOpaqueValue(rawProof);
  await prisma.$transaction(async (tx) => {
    await tx.customerAccountDeletionProof.deleteMany({ where: { expiresAt: { lte: now } } });
    await tx.customerAccountDeletionProof.create({
      data: { tokenHash, userId: access.userId, sessionId: session.session.id, expiresAt: new Date(now.getTime() + CUSTOMER_DELETION_PROOF_TTL_MS) },
    });
  });
  const response = NextResponse.json({ authorized: true, expiresInSeconds: 300 }, { headers: noStore });
  response.headers.append("Set-Cookie", serializeDeletionProofCookie(rawProof));
  return response;
}
