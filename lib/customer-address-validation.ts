import { z } from "zod";

const addressFields = z.object({
  label: z.enum(["HOME", "OFFICE", "OTHER"]).default("OTHER"),
  fullName: z.string().trim().min(1).max(200),
  phone: z.string().trim().min(3).max(40),
  country: z.string().trim().min(2).max(100),
  state: z.string().trim().max(100).nullable().optional(),
  city: z.string().trim().min(1).max(100),
  postalCode: z.string().trim().min(1).max(30),
  addressLine1: z.string().trim().min(1).max(250),
  addressLine2: z.string().trim().max(250).nullable().optional(),
  isDefault: z.boolean().optional(),
}).strict();

export const customerAddressCreateSchema = addressFields;
export const customerAddressUpdateSchema = addressFields.partial().strict().refine((input) => Object.keys(input).length > 0, "At least one address field is required.");
