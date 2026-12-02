import { z } from "zod";

/**
 * Client record fields, shared by the add/edit form, CSV import and the
 * public intake form. Safe to import on the client (used for import previews).
 */

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => v || null);

export const clientFieldsSchema = z.object({
  firstName: z.string().trim().min(1, "First name is required").max(80),
  lastName: optionalText(80),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(200)
    .optional()
    .transform((v) => v || null)
    .refine((v) => v === null || z.email().safeParse(v).success, "Enter a valid email"),
  phone: optionalText(40),
  countryOfOrigin: optionalText(80),
  currentLocation: optionalText(120),
  targetRole: optionalText(120),
  notes: optionalText(2000),
});

export function readClientFields(formData: FormData) {
  const get = (k: string) => {
    const v = formData.get(k);
    return typeof v === "string" ? v : undefined;
  };
  return clientFieldsSchema.safeParse({
    firstName: get("firstName") ?? "",
    lastName: get("lastName"),
    email: get("email"),
    phone: get("phone"),
    countryOfOrigin: get("countryOfOrigin"),
    currentLocation: get("currentLocation"),
    targetRole: get("targetRole"),
    notes: get("notes"),
  });
}

export const clientFieldsToRow = (v: z.infer<typeof clientFieldsSchema>) => ({
  first_name: v.firstName,
  last_name: v.lastName,
  email: v.email,
  phone: v.phone,
  country_of_origin: v.countryOfOrigin,
  current_location: v.currentLocation,
  target_role: v.targetRole,
  notes: v.notes,
});


export type ClientFields = z.infer<typeof clientFieldsSchema>;
