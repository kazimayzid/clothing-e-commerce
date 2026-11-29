import { z } from "zod";

export function canRetryWishlistMergeForAccount(pendingOwnerId: string | null, currentUserId: string) {
  return pendingOwnerId === null || pendingOwnerId === currentUserId;
}

export const wishlistProductIdSchema = z.string().trim().min(1).max(30);
export const addWishlistItemSchema = z.object({ productId: wishlistProductIdSchema }).strict();
export const mergeWishlistSchema = z.object({
  productIds: z.array(wishlistProductIdSchema).max(500),
}).strict().superRefine(({ productIds }, context) => {
  if (new Set(productIds).size !== productIds.length) {
    context.addIssue({ code: "custom", path: ["productIds"], message: "Each product can appear only once." });
  }
});
