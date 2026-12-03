import { z } from "zod";

export const customerListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(120).default(""),
  status: z.enum(["ACTIVE", "BLOCKED", "DELETED", "ALL"]).default("ALL"),
  registeredFrom: z.coerce.date().optional(),
  registeredTo: z.coerce.date().optional(),
  sort: z.enum(["createdAt", "name"]).default("createdAt"),
  direction: z.enum(["asc", "desc"]).default("desc"),
});

export const customerProfileUpdateSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  phone: z.union([z.string().trim().max(40), z.null()]).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, "At least one profile field is required.");

export const customerBlockSchema = z.object({ reason: z.string().trim().min(10).max(500) }).strict();
export const customerNoteSchema = z.object({ content: z.string().trim().min(1).max(5000) }).strict();

export function inclusiveDateEnd(value: Date | undefined) {
  if (!value) return undefined;
  const end = new Date(value);
  end.setUTCHours(23, 59, 59, 999);
  return end;
}
