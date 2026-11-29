import { z } from "zod";

export const wishlistItemResponseSchema = z.object({
  id: z.string(),
  productId: z.string(),
  title: z.string(),
  slug: z.string(),
  price: z.number(),
  currency: z.string(),
  imageSrc: z.string(),
  isAvailable: z.boolean(),
  createdAt: z.string(),
});

export const wishlistSnapshotResponseSchema = z.object({
  id: z.string().nullable(),
  items: z.array(wishlistItemResponseSchema),
});

export const wishlistResponseSchema = z.object({ wishlist: wishlistSnapshotResponseSchema });
export const wishlistMergeResponseSchema = z.object({
  wishlist: wishlistSnapshotResponseSchema,
  mergedProductIds: z.array(z.string()),
  unavailableProductIds: z.array(z.string()),
});

export const wishlistApiErrorSchema = z.object({ error: z.string(), code: z.string().optional() });
