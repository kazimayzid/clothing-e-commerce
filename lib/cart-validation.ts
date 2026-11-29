import { z } from "zod";

const variantId = z.uuid();
const quantity = z.number().int().min(1).max(100);

export const addCartItemSchema = z.object({
  variantId,
  quantity,
});

export const updateCartItemSchema = z.object({
  quantity: quantity.min(1).max(100),
});

const guestMergeItemSchema = z.object({
  variantId,
  quantity,
  expectedQuantity: z.number().int().min(0).max(100),
});

export const guestCartMergeSchema = z.object({
  operationId: z.uuid(),
  items: z.array(guestMergeItemSchema).max(100),
}).superRefine(({ items }, context) => {
  const seen = new Set<string>();
  items.forEach((item, index) => {
    if (seen.has(item.variantId)) {
      context.addIssue({ code: "custom", path: ["items", index, "variantId"], message: "Each variant can appear only once in the guest cart." });
    }
    seen.add(item.variantId);
  });
  if (items.reduce((total, item) => total + item.quantity, 0) > 1000) {
    context.addIssue({ code: "custom", path: ["items"], message: "A guest cart can contain up to 1,000 items in total." });
  }
});

export const guestCartMergeItemsSchema = z.object({
  items: z.array(guestMergeItemSchema).max(100),
}).superRefine(({ items }, context) => {
  const seen = new Set<string>();
  items.forEach((item, index) => {
    if (seen.has(item.variantId)) {
      context.addIssue({ code: "custom", path: ["items", index, "variantId"], message: "Each variant can appear only once in the guest cart." });
    }
    seen.add(item.variantId);
  });
  if (items.reduce((total, item) => total + item.quantity, 0) > 1000) {
    context.addIssue({ code: "custom", path: ["items"], message: "A guest cart can contain up to 1,000 items in total." });
  }
});

export type AddCartItemInput = z.infer<typeof addCartItemSchema>;
export type UpdateCartItemInput = z.infer<typeof updateCartItemSchema>;
export type GuestCartMergeInput = z.infer<typeof guestCartMergeSchema>;
