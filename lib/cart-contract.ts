import { z } from "zod";

export const cartItemResponseSchema = z.object({
  id: z.string(),
  productId: z.string().optional(),
  variantId: z.string().optional(),
  sku: z.string().optional(),
  currency: z.string().optional(),
  selectedOptions: z.object({ color: z.string().optional(), size: z.string().optional() }).optional(),
  title: z.string(),
  variant: z.string(),
  price: z.number(),
  quantity: z.number().int(),
  imageSrc: z.string(),
  slug: z.string().optional(),
  stockQuantity: z.number().int().optional(),
  isAvailable: z.boolean().optional(),
  availabilityMessage: z.string().optional(),
});

export const cartSnapshotResponseSchema = z.object({
  id: z.string().nullable(),
  items: z.array(cartItemResponseSchema),
});

export const cartResponseSchema = z.object({
  cart: cartSnapshotResponseSchema,
  addResult: z.enum(["added", "already-added"]).optional(),
});

export const cartMergeResponseSchema = z.object({
  cart: cartSnapshotResponseSchema,
  results: z.array(z.object({
    variantId: z.string(),
    state: z.enum(["merged", "unchanged", "unavailable", "rejected"]),
    addedQuantity: z.number().int(),
    finalQuantity: z.number().int().nullable(),
    reason: z.string().optional(),
  })),
  totals: z.object({
    merged: z.number().int(),
    unchanged: z.number().int(),
    unavailable: z.number().int(),
    rejected: z.number().int(),
    adjusted: z.number().int(),
  }),
});

export const cartErrorResponseSchema = z.object({
  error: z.string(),
  code: z.string().optional(),
});
