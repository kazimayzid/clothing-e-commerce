import { z } from "zod";

export function canRetryWishlistMergeForAccount(pendingOwnerId: string | null, currentUserId: string) {
  return pendingOwnerId === null || pendingOwnerId === currentUserId;
}

export function deduplicateWishlistItemsById<T extends { id: string }>(items: T[]) {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}

export function mergeWishlistDisplayItems<ServerItem extends { id: string; productId?: string }, GuestItem extends { id: string }>(
  serverItems: ServerItem[],
  guestItems: GuestItem[],
  unavailableProductIds: readonly string[] = [],
) {
  const seen = new Set(serverItems.map((item) => item.productId ?? item.id));
  const unavailable = new Set(unavailableProductIds);
  const remaining = guestItems.filter((item) => !seen.has(item.id));
  return [
    ...serverItems,
    ...remaining.map((item) => ({ ...item, isAvailable: !unavailable.has(item.id) })),
  ];
}

export const wishlistProductIdSchema = z.string().trim().min(1).max(30);
export const addWishlistItemSchema = z.object({ productId: wishlistProductIdSchema }).strict();
export const mergeWishlistSchema = z.object({
  productIds: z.array(wishlistProductIdSchema).max(500),
  expectedUserId: z.string().trim().min(1).max(128),
}).strict().superRefine(({ productIds }, context) => {
  if (new Set(productIds).size !== productIds.length) {
    context.addIssue({ code: "custom", path: ["productIds"], message: "Each product can appear only once." });
  }
});
