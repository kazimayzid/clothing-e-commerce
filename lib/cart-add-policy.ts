export type CartAddResult = "added" | "already-added";

export function resolveCartAddResult(existingVariantId: string | null | undefined, requestedVariantId: string): CartAddResult {
  return existingVariantId === requestedVariantId ? "already-added" : "added";
}
