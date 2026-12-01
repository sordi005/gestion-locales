import { z } from "zod";

import { MAX_SLUG_LENGTH } from "./slug";
import { ARGENTINA_TIMEZONES } from "./timezones";

// Esquemas de toda entrada del admin (regla 3: Zod antes de tocar la base). Los
// mensajes son los que ve la persona, en castellano. Módulo puro.

const MAX_NAME = 120;
const MAX_ADDRESS = 200;
const MAX_EMAIL = 254;

const MESSAGES = {
  orgName: "Escribí el nombre del comercio.",
  locationName: "Escribí el nombre del local.",
  nameTooLong: `El nombre puede tener hasta ${MAX_NAME} caracteres.`,
  slugRequired: "Escribí el slug del comercio.",
  slugPattern:
    "El slug solo puede tener minúsculas, números y guiones simples.",
  slugTooLong: `El slug puede tener hasta ${MAX_SLUG_LENGTH} caracteres.`,
  timezone: "Elegí una zona horaria de Argentina.",
  addressTooLong: `La dirección puede tener hasta ${MAX_ADDRESS} caracteres.`,
  organization: "El comercio no es válido.",
  membership: "La membresía no es válida.",
  emailRequired: "Escribí el email.",
  emailInvalid: "Escribí un email válido.",
  emailTooLong: `El email puede tener hasta ${MAX_EMAIL} caracteres.`,
  fullName: "Escribí el nombre de la persona.",
  role: "Elegí un rol.",
  location: "Uno de los locales no es válido.",
  locationsRequired: "Elegí al menos un local.",
  ownerWithLocations:
    "El dueño accede a todos los locales: no hace falta elegir ninguno.",
} as const;

/** Recorta y junta los espacios repetidos (incluye saltos de línea y tabs). */
function normalizeSpaces(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

/** Texto obligatorio de 1 a `max` caracteres, con los espacios normalizados. */
function requiredText(required: string, tooLong: string, max: number) {
  return z
    .string({ error: required })
    .transform(normalizeSpaces)
    .pipe(z.string().min(1, required).max(max, tooLong));
}

// `z.guid()` y no `z.uuid()`: el seed de desarrollo usa ids con variante fuera de
// RFC 4122 que `z.uuid()` rechaza (mismo criterio que el catálogo).
const idSchema = (message: string) => z.guid({ error: message });

export const createOrganizationSchema = z.object({
  name: requiredText(MESSAGES.orgName, MESSAGES.nameTooLong, MAX_NAME),
  slug: z
    .string({ error: MESSAGES.slugRequired })
    .min(1, MESSAGES.slugRequired)
    .max(MAX_SLUG_LENGTH, MESSAGES.slugTooLong)
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, MESSAGES.slugPattern),
  timezone: z.enum(ARGENTINA_TIMEZONES, { error: MESSAGES.timezone }),
});

export type CreateOrganizationInput = z.infer<typeof createOrganizationSchema>;

export const createLocationSchema = z.object({
  organizationId: idSchema(MESSAGES.organization),
  name: requiredText(MESSAGES.locationName, MESSAGES.nameTooLong, MAX_NAME),
  // Vacía o sin escribir = sin dirección.
  address: z
    .string()
    .transform(normalizeSpaces)
    .pipe(z.string().max(MAX_ADDRESS, MESSAGES.addressTooLong))
    .transform((value) => (value === "" ? undefined : value))
    .optional(),
});

export type CreateLocationInput = z.infer<typeof createLocationSchema>;

export const MEMBER_ROLES = ["owner", "manager", "employee"] as const;

export type MemberRole = (typeof MEMBER_ROLES)[number];

export const inviteMemberSchema = z
  .object({
    organizationId: idSchema(MESSAGES.organization),
    email: z
      .string({ error: MESSAGES.emailRequired })
      .trim()
      .toLowerCase()
      .pipe(
        z
          .string()
          .min(1, MESSAGES.emailRequired)
          .max(MAX_EMAIL, MESSAGES.emailTooLong),
      )
      .pipe(z.email(MESSAGES.emailInvalid)),
    fullName: requiredText(MESSAGES.fullName, MESSAGES.nameTooLong, MAX_NAME),
    role: z.enum(MEMBER_ROLES, { error: MESSAGES.role }),
    // Un id repetido no es un error de la persona: se junta (la base también los ignora).
    locationIds: z
      .array(idSchema(MESSAGES.location), { error: MESSAGES.location })
      .transform((ids) => [...new Set(ids)]),
  })
  .superRefine((value, ctx) => {
    // RN-TE-03: el dueño accede a todos los locales; el resto, a los que se le asignan.
    if (value.role === "owner" && value.locationIds.length > 0) {
      ctx.addIssue({
        code: "custom",
        path: ["locationIds"],
        message: MESSAGES.ownerWithLocations,
      });
    }
    if (value.role !== "owner" && value.locationIds.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["locationIds"],
        message: MESSAGES.locationsRequired,
      });
    }
  });

export type InviteMemberInput = z.infer<typeof inviteMemberSchema>;

/** Deshabilitar y reactivar reciben lo mismo: la membresía. */
export const membershipActionSchema = z.object({
  membershipId: idSchema(MESSAGES.membership),
});

export type MembershipActionInput = z.infer<typeof membershipActionSchema>;

/** El email y el nombre se leen de la base, nunca de la entrada. */
export const resendInvitationSchema = z.object({
  organizationId: idSchema(MESSAGES.organization),
  membershipId: idSchema(MESSAGES.membership),
});

export type ResendInvitationInput = z.infer<typeof resendInvitationSchema>;

/** El primer mensaje de cada campo con error, para que el formulario lo marque. */
export function fieldErrorsFromZod(
  error: z.ZodError,
): Readonly<Record<string, string>> {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const field = String(issue.path[0] ?? "");
    if (field !== "" && fields[field] === undefined) {
      fields[field] = issue.message;
    }
  }
  return fields;
}

/** El orgId de la URL del detalle: mal formado es el 404 uniforme. */
export const organizationIdSchema = idSchema(MESSAGES.organization);
