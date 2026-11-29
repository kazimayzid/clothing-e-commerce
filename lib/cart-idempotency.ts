import { createHash } from "node:crypto";

export type CartMergeHashLine = {
  variantId: string;
  quantity: number;
  expectedQuantity: number;
};

export function hashCartMergeRequest(items: readonly CartMergeHashLine[]) {
  const canonical = [...items]
    .sort((left, right) => left.variantId.localeCompare(right.variantId))
    .map(({ variantId, quantity, expectedQuantity }) => ({ variantId, quantity, expectedQuantity }));
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}
