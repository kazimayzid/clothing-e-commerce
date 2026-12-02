import { z } from "zod";

export const couponQuoteResponseSchema = z.object({
  valid: z.boolean(),
  code: z.string(),
  name: z.string().optional(),
  discountType: z.enum(["PERCENTAGE", "FIXED_AMOUNT", "FREE_SHIPPING"]).optional(),
  discountValue: z.number().optional(),
  errorCode: z.string().optional(),
  message: z.string().optional(),
  summary: z.object({
    currency: z.string().length(3), subtotal: z.number(), eligibleSubtotal: z.number(), discountAmount: z.number(),
    shippingAmount: z.number().nullable(), shippingDiscount: z.number().nullable(), total: z.number().nullable(),
  }),
});

export type CouponQuote = z.infer<typeof couponQuoteResponseSchema>;
