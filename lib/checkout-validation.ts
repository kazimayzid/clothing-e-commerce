import { z } from "zod";

const checkoutLineSchema = z.object({ variantId: z.uuid(), quantity: z.number().int().min(1).max(100) }).strict();
const checkoutAddressSchema = z.object({
  name: z.string().trim().min(1).max(200),
  phone: z.string().trim().min(3).max(40),
  country: z.string().trim().min(2).max(100),
  state: z.string().trim().max(100).nullable().optional(),
  city: z.string().trim().min(1).max(100),
  postalCode: z.string().trim().min(1).max(30),
  addressLine1: z.string().trim().min(1).max(250),
  addressLine2: z.string().trim().max(250).nullable().optional(),
}).strict();

export const checkoutRequestSchema = z.object({
  idempotencyKey: z.uuid(),
  couponCode: z.string().trim().min(3).max(32).regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/).transform((value) => value.toUpperCase()).optional(),
  contactName: z.string().trim().min(1).max(200),
  contactEmail: z.email().max(320),
  contactPhone: z.string().trim().min(3).max(40),
  shipping: checkoutAddressSchema,
  items: z.array(checkoutLineSchema).max(100),
}).strict().superRefine((input, context) => {
  const items = input.items;
  const ids = new Set<string>();
  items.forEach((item, index) => {
    if (ids.has(item.variantId)) context.addIssue({ code: "custom", path: ["items", index, "variantId"], message: "Each product option must be listed once." });
    ids.add(item.variantId);
  });
  if (items.reduce((total, item) => total + item.quantity, 0) > 1000) context.addIssue({ code: "custom", path: ["items"], message: "An order cannot contain more than 1,000 units." });
});

export type CheckoutRequest = z.infer<typeof checkoutRequestSchema>;
