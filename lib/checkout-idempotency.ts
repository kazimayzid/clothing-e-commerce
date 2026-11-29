import { createHash } from "node:crypto";

export function checkoutIdempotencyKey(ownerKey: string, operationKey: string) {
  return createHash("sha256").update(`${ownerKey}:${operationKey}`).digest("hex");
}

export function checkoutRequestHash(ownerKey: string, canonicalRequest: string) {
  return createHash("sha256").update(`${ownerKey}:${canonicalRequest}`).digest("hex");
}

export function isCheckoutRequestReplay(storedRequestHash: string, incomingRequestHash: string) {
  return storedRequestHash === incomingRequestHash;
}
