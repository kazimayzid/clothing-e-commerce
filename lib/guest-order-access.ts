import { createHash, randomBytes } from "node:crypto";

const TOKEN_BYTES = 32;
export const GUEST_ORDER_PROOF_TTL_MS = 24 * 60 * 60 * 1000;
export const GUEST_ORDER_VIEW_TTL_MS = 30 * 60 * 1000;

export function createGuestOrderToken() {
  const token = randomBytes(TOKEN_BYTES).toString("base64url");
  return { token, hash: hashGuestOrderToken(token) };
}

export function hashGuestOrderToken(token: string) {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function isGuestOrderProofFormatValid(token: string) {
  return /^[A-Za-z0-9_-]{43}$/.test(token);
}

export function isGuestCheckoutSessionTokenFormatValid(token: string) {
  return /^[A-Za-z0-9_-]{64}$/.test(token);
}

export function canRecoverGuestOrderAccess(input: { orderUserId: string | null; orderGuestSessionId: string | null; sessionId: string }) {
  return input.orderUserId === null && input.orderGuestSessionId === input.sessionId;
}

export function isGuestOrderProofUsable(input: { expiresAt: Date; consumedAt: Date | null; revokedAt: Date | null }, now = new Date()) {
  return input.expiresAt > now && input.consumedAt === null && input.revokedAt === null;
}

export function isGuestOrderViewUsable(input: { expiresAt: Date | null; revokedAt: Date | null }, now = new Date()) {
  return input.expiresAt !== null && input.expiresAt > now && input.revokedAt === null;
}
