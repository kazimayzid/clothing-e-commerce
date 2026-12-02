import { z } from "zod";

const code = z.string().trim().min(3).max(32).regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/).transform((value) => value.toUpperCase());
const money = z.string().regex(/^\d{1,10}(?:\.\d{1,2})?$/);
const uniqueIds = z.array(z.string().min(1).max(30)).max(200).refine((values) => new Set(values).size === values.length, "IDs must be unique.");

export const couponQuoteRequestSchema = z.object({
  code,
  items: z.array(z.object({ variantId: z.uuid(), quantity: z.number().int().min(1).max(100) }).strict()).max(100).optional(),
}).strict().superRefine((input, context) => {
  if (input.items && new Set(input.items.map(({ variantId }) => variantId)).size !== input.items.length) context.addIssue({ code: "custom", path: ["items"], message: "Each variant can be listed once." });
  if (input.items && input.items.reduce((total, line) => total + line.quantity, 0) > 1000) context.addIssue({ code: "custom", path: ["items"], message: "Cart quantity exceeds the allowed limit." });
});

export const couponConfigSchema = z.object({
  code,
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(5000).nullable().optional(),
  discountType: z.enum(["PERCENTAGE", "FIXED_AMOUNT", "FREE_SHIPPING"]),
  discountValue: money.optional(),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).nullable().optional(),
  minimumSubtotal: money,
  maximumDiscountAmount: money.nullable().optional(),
  startsAt: z.iso.datetime({ offset: true }),
  expiresAt: z.iso.datetime({ offset: true }),
  usageLimit: z.number().int().min(1).nullable().optional(),
  perCustomerUsageLimit: z.number().int().min(1).nullable().optional(),
  firstOrderOnly: z.boolean(),
  allowGuestCustomers: z.boolean(),
  isActive: z.boolean(),
  includedProductIds: uniqueIds,
  excludedProductIds: uniqueIds,
  includedCategoryIds: z.array(z.uuid()).max(200).refine((values) => new Set(values).size === values.length),
  excludedCategoryIds: z.array(z.uuid()).max(200).refine((values) => new Set(values).size === values.length),
  assignedSuperAdminIds: z.array(z.string().min(1).max(200)).min(1).max(50).refine((values) => new Set(values).size === values.length, "Super Admin assignments must be unique."),
}).strict().superRefine((input, context) => {
  const value = input.discountValue === undefined ? null : Number(input.discountValue);
  if (input.discountType === "PERCENTAGE" && (value === null || value <= 0 || value > 100)) context.addIssue({ code: "custom", path: ["discountValue"], message: "Percentage must be greater than 0 and no more than 100." });
  if (input.discountType === "FIXED_AMOUNT" && (value === null || value <= 0)) context.addIssue({ code: "custom", path: ["discountValue"], message: "Fixed discount must be greater than zero." });
  if (input.discountType === "FREE_SHIPPING" && value !== null && value !== 0) context.addIssue({ code: "custom", path: ["discountValue"], message: "Free shipping coupons do not use a discount value." });
  if (input.discountType === "FIXED_AMOUNT" && !input.currency) context.addIssue({ code: "custom", path: ["currency"], message: "Fixed amount coupons require a currency." });
  if ((input.discountType === "PERCENTAGE" && input.maximumDiscountAmount || Number(input.minimumSubtotal) > 0) && !input.currency) context.addIssue({ code: "custom", path: ["currency"], message: "A currency is required for a discount cap or minimum subtotal." });
  if (input.discountType !== "PERCENTAGE" && input.maximumDiscountAmount) context.addIssue({ code: "custom", path: ["maximumDiscountAmount"], message: "Only percentage coupons can use a maximum discount cap." });
  if (input.discountType === "FREE_SHIPPING" && Number(input.minimumSubtotal) === 0 && input.currency) context.addIssue({ code: "custom", path: ["currency"], message: "A currency is only used for a minimum subtotal." });
  if (input.discountType === "PERCENTAGE" && !input.maximumDiscountAmount && Number(input.minimumSubtotal) === 0 && input.currency) context.addIssue({ code: "custom", path: ["currency"], message: "A currency is only used for a discount cap or minimum subtotal." });
  if (new Date(input.expiresAt) <= new Date(input.startsAt)) context.addIssue({ code: "custom", path: ["expiresAt"], message: "Expiration must be later than the start date." });
  const productOverlap = input.includedProductIds.filter((id) => input.excludedProductIds.includes(id));
  const categoryOverlap = input.includedCategoryIds.filter((id) => input.excludedCategoryIds.includes(id));
  if (productOverlap.length) context.addIssue({ code: "custom", path: ["excludedProductIds"], message: "A product cannot be both included and excluded." });
  if (categoryOverlap.length) context.addIssue({ code: "custom", path: ["excludedCategoryIds"], message: "A category cannot be both included and excluded." });
});

export type CouponConfigInput = z.infer<typeof couponConfigSchema>;
