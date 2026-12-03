import { Prisma } from "@/generated/prisma/client";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { canDeleteCustomerAccount, createCustomerTombstoneIdentity } from "@/lib/customer-deletion-policy";
import { consumeOneTimeProof, hashOpaqueValue, isDeletionProofBoundToRequest, readDeletionProofCookie, serializeDeletionProofCookie } from "@/lib/customer-deletion-reauth";
import { requireCustomerCartAccess } from "@/lib/cart-api";

export const runtime = "nodejs";

const noStore = { "Cache-Control": "private, no-store" };

function withProofCookieCleared(headers = new Headers(noStore)) {
  headers.append("Set-Cookie", serializeDeletionProofCookie("", 0));
  return headers;
}

export async function DELETE(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin || origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "This account request must come from this website.", code: "INVALID_ORIGIN" }, { status: 403, headers: noStore });
  }

  const access = await requireCustomerCartAccess(request);
  if (!access.ok) return access.response;
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session || session.user.id !== access.userId) {
    return NextResponse.json({ error: "Sign in again before deleting your account.", code: "REAUTHENTICATION_REQUIRED" }, { status: 401, headers: noStore });
  }
  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      id: true,
      email: true,
      isActive: true,
      isProtectedSuperAdmin: true,
      roles: { select: { role: { select: { scope: true } } } },
      customerProfile: { select: { status: true } },
    },
  });
  const scopes = user?.roles.map(({ role }) => role.scope) ?? [];
  if (!user || !canDeleteCustomerAccount({
    isActive: Boolean(user?.isActive),
    isProtectedSuperAdmin: Boolean(user?.isProtectedSuperAdmin),
    scopes,
    customerStatus: user?.customerProfile?.status ?? null,
  })) {
    return NextResponse.json({ error: "This account is not eligible for customer account deletion.", code: "CUSTOMER_ACCESS_REQUIRED" }, { status: 403, headers: noStore });
  }

  const rawProof = readDeletionProofCookie(request.headers.get("cookie"));
  if (!rawProof) {
    return NextResponse.json({ error: "Reauthenticate with your password or linked Google account before deleting.", code: "REAUTHENTICATION_REQUIRED" }, { status: 428, headers: noStore });
  }
  const now = new Date();
  const proof = await prisma.customerAccountDeletionProof.findUnique({ where: { tokenHash: hashOpaqueValue(rawProof) }, select: { id: true, userId: true, sessionId: true, expiresAt: true } });
  const boundToRequest = proof && isDeletionProofBoundToRequest({
    proofUserId: proof.userId,
    proofSessionId: proof.sessionId,
    proofExpiresAt: proof.expiresAt,
    userId: session.user.id,
    sessionId: session.session.id,
    now,
  });
  const proofConsumed = boundToRequest && await consumeOneTimeProof(() => prisma.customerAccountDeletionProof.deleteMany({
    where: { id: proof.id, tokenHash: hashOpaqueValue(rawProof), userId: session.user.id, sessionId: session.session.id, expiresAt: { gt: now } },
  }));
  if (!proofConsumed) {
    return NextResponse.json({ error: "Your reauthentication expired or was already used. Verify again and retry.", code: "REAUTHENTICATION_REQUIRED" }, { status: 428, headers: withProofCookieCleared() });
  }

  let signOutCookie: string | null = null;
  try {
    // Capture the Better Auth cookie-expiry response before the transaction so
    // even a storage failure leaves this browser safely signed out and retryable.
    const signOut = await auth.api.signOut({ headers: request.headers, asResponse: true });
    signOutCookie = signOut.headers.get("set-cookie");
    await prisma.$transaction(async (tx) => {
      const current = await tx.user.findUnique({
        where: { id: user.id },
        select: {
          id: true,
          email: true,
          isActive: true,
          isProtectedSuperAdmin: true,
          roles: { select: { role: { select: { scope: true } } } },
          customerProfile: { select: { status: true } },
        },
      });
      const currentScopes = current?.roles.map(({ role }) => role.scope) ?? [];
      if (!current || !canDeleteCustomerAccount({
        isActive: Boolean(current?.isActive),
        isProtectedSuperAdmin: Boolean(current?.isProtectedSuperAdmin),
        scopes: currentScopes,
        customerStatus: current?.customerProfile?.status ?? null,
      })) throw new Error("ACCOUNT_NOT_ELIGIBLE");

      const tombstone = createCustomerTombstoneIdentity(user.id);
      await tx.user.update({
        where: { id: user.id },
        data: tombstone,
      });
      await tx.customerProfile.update({
        where: { userId: user.id },
        data: { status: "DELETED", deletedAt: new Date(), phone: null, blockedAt: null, blockedById: null, blockReason: null },
      });

      // Remove account credentials and private account-owned data. The User row
      // remains as the stable internal identity referenced by historical orders.
      await tx.session.deleteMany({ where: { userId: user.id } });
      await tx.account.deleteMany({ where: { userId: user.id } });
      await tx.verification.deleteMany({
        where: {
          OR: [
            { identifier: { in: [current.email, current.email.toLowerCase()] } },
            // Better Auth password-reset verifications store the owning user ID as value.
            { value: user.id },
          ],
        },
      });
      await tx.customerAddress.deleteMany({ where: { userId: user.id } });
      await tx.wishlist.deleteMany({ where: { userId: user.id } });
      await tx.cart.deleteMany({ where: { userId: user.id } });
      await tx.cartMergeReceipt.deleteMany({ where: { userId: user.id } });
      await tx.customerNote.deleteMany({ where: { customerId: user.id } });

      // Preserve previous admin audit entries; this new event stores no former
      // customer name, email, phone, address, or credentials.
      await tx.adminAuditLog.create({
        data: {
          actorName: "Customer self-service",
          actorRoles: ["CUSTOMER"],
          actorIsSuperAdmin: false,
          action: "customers.account_deleted",
          category: "CUSTOMER",
          riskLevel: "HIGH",
          description: "Customer permanently deleted their account; Order and required business history were retained.",
          targetType: "CUSTOMER",
          targetId: user.id,
          targetName: "Deleted Customer",
          beforeState: { status: current.customerProfile?.status ?? "ACTIVE" },
          afterState: { status: "DELETED", identityAnonymized: true, orderHistoryRetained: true },
          changedFields: ["name", "email", "image", "isActive", "customerProfile.phone", "customerProfile.status", "customerProfile.deletedAt", "accounts", "sessions", "addresses", "cart", "wishlist"],
          success: true,
        },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    const headers = new Headers(noStore);
    if (signOutCookie) headers.append("set-cookie", signOutCookie);
    withProofCookieCleared(headers);
    return NextResponse.json({ success: true, redirectTo: "/account-deleted" }, { headers });
  } catch (error) {
    const errorHeaders = new Headers(noStore);
    if (signOutCookie) errorHeaders.append("set-cookie", signOutCookie);
    withProofCookieCleared(errorHeaders);
    if (error instanceof Error && error.message === "ACCOUNT_NOT_ELIGIBLE") {
      return NextResponse.json({ error: "This account can no longer be deleted from the current session. Sign in again to retry.", code: "ACCOUNT_NOT_ELIGIBLE" }, { status: 409, headers: errorHeaders });
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return NextResponse.json({ error: "Your account changed while deletion was processing. Sign in again and retry.", code: "ACCOUNT_CHANGED" }, { status: 409, headers: errorHeaders });
    }
    console.error("Customer account deletion failed", error);
    return NextResponse.json({ error: "We could not complete account deletion. Your account data was not confirmed as deleted; please sign in again to retry or contact support.", code: "ACCOUNT_DELETE_FAILED" }, { status: 500, headers: errorHeaders });
  }
}
