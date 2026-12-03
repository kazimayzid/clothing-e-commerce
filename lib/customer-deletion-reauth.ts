import { createHash, randomBytes } from "node:crypto";

export const CUSTOMER_DELETION_PROOF_TTL_MS = 5 * 60 * 1000;
export const CUSTOMER_DELETION_PROOF_COOKIE = "lc_account_deletion_proof";
export const CUSTOMER_DELETION_PROOF_COOKIE_PATH = "/api/v1/customer/account";

export function randomOpaqueValue(bytes = 32) {
  return randomBytes(bytes).toString("base64url");
}

export function hashOpaqueValue(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function serializeDeletionProofCookie(value: string, maxAgeSeconds = 300) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${CUSTOMER_DELETION_PROOF_COOKIE}=${value}; Path=${CUSTOMER_DELETION_PROOF_COOKIE_PATH}; Max-Age=${maxAgeSeconds}; HttpOnly; SameSite=Strict${secure}`;
}

export function readDeletionProofCookie(cookieHeader: string | null) {
  if (!cookieHeader) return null;
  for (const piece of cookieHeader.split(";")) {
    const [name, ...valueParts] = piece.trim().split("=");
    if (name !== CUSTOMER_DELETION_PROOF_COOKIE) continue;
    const value = valueParts.join("=");
    return /^[A-Za-z0-9_-]{40,64}$/.test(value) ? value : null;
  }
  return null;
}

export async function consumeOneTimeProof(
  deleteMatchingProof: () => Promise<{ count: number }>,
) {
  const result = await deleteMatchingProof();
  return result.count === 1;
}

export function isDeletionProofBoundToRequest(input: {
  proofUserId: string;
  proofSessionId: string;
  proofExpiresAt: Date;
  userId: string;
  sessionId: string;
  now?: Date;
}) {
  const now = input.now ?? new Date();
  return input.proofUserId === input.userId
    && input.proofSessionId === input.sessionId
    && input.proofExpiresAt.getTime() > now.getTime();
}

export async function verifyCurrentPasswordSafely(verify: () => Promise<unknown>) {
  try {
    await verify();
    return true;
  } catch {
    return false;
  }
}

