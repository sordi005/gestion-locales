import { describe, expect, it } from "vitest";
import type { z } from "zod";

import {
  createLocationSchema,
  createOrganizationSchema,
  fieldErrorsFromZod,
  inviteMemberSchema,
  membershipActionSchema,
  resendInvitationSchema,
} from "../domain/schemas";

const ORG = "0192f0c8-0000-7000-8000-000000000001";
const LOC_A = "0192f0c8-0000-7000-8000-0000000000a1";
const LOC_B = "0192f0c8-0000-7000-8000-0000000000b2";
const MEMBERSHIP = "0192f0c8-0000-7000-8000-0000000000c3";

/** Mensaje de cada campo con error (el primero), o null si el esquema acepta. */
function errorsOf(schema: z.ZodType, input: unknown) {
  const result = schema.safeParse(input);
  return result.success ? null : fieldErrorsFromZod(result.error);
}

describe("createOrganizationSchema", () => {
  const valid = {
    name: "Kiosco Norte",
    slug: "kiosco-norte",
    timezone: "America/Argentina/Mendoza",
  };

  it("acepta una organización válida", () => {
    expect(createOrganizationSchema.parse(valid)).toEqual(valid);
  });

  it("normaliza los espacios del nombre", () => {
    const parsed = createOrganizationSchema.parse({
      ...valid,
      name: "  Kiosco   Norte \n",
    });
    expect(parsed.name).toBe("Kiosco Norte");
  });

  it.each([
    ["name", { ...valid, name: "   " }, "Escribí el nombre del comercio."],
    [
      "name",
      { ...valid, name: "a".repeat(121) },
      "El nombre puede tener hasta 120 caracteres.",
    ],
    ["name", { ...valid, name: undefined }, "Escribí el nombre del comercio."],
    ["slug", { ...valid, slug: "" }, "Escribí el slug del comercio."],
    [
      "slug",
      { ...valid, slug: "Kiosco Norte" },
      "El slug solo puede tener minúsculas, números y guiones simples.",
    ],
    [
      "slug",
      { ...valid, slug: "kiosco--norte" },
      "El slug solo puede tener minúsculas, números y guiones simples.",
    ],
    [
      "slug",
      { ...valid, slug: "-kiosco" },
      "El slug solo puede tener minúsculas, números y guiones simples.",
    ],
    [
      "slug",
      { ...valid, slug: "a".repeat(64) },
      "El slug puede tener hasta 63 caracteres.",
    ],
    [
      "timezone",
      { ...valid, timezone: "America/Santiago" },
      "Elegí una zona horaria de Argentina.",
    ],
    [
      "timezone",
      { ...valid, timezone: undefined },
      "Elegí una zona horaria de Argentina.",
    ],
  ])("rechaza %s inválido: %j", (field, input, message) => {
    expect(errorsOf(createOrganizationSchema, input)?.[field]).toBe(message);
  });

  it("acepta un slug de 63 caracteres y uno con números", () => {
    expect(
      createOrganizationSchema.safeParse({ ...valid, slug: "a".repeat(63) })
        .success,
    ).toBe(true);
    expect(
      createOrganizationSchema.safeParse({ ...valid, slug: "kiosco-24hs" })
        .success,
    ).toBe(true);
  });
});

describe("createLocationSchema", () => {
  const valid = { organizationId: ORG, name: "Local Centro" };

  it("acepta el local con y sin dirección", () => {
    expect(createLocationSchema.parse(valid)).toEqual({
      organizationId: ORG,
      name: "Local Centro",
    });
    expect(
      createLocationSchema.parse({ ...valid, address: " San Martín 123 " }),
    ).toEqual({ ...valid, address: "San Martín 123" });
  });

  it("trata una dirección vacía como sin dirección", () => {
    const parsed = createLocationSchema.parse({ ...valid, address: "   " });
    expect(parsed.address).toBeUndefined();
  });

  it.each([
    ["name", { ...valid, name: "" }, "Escribí el nombre del local."],
    [
      "name",
      { ...valid, name: "x".repeat(121) },
      "El nombre puede tener hasta 120 caracteres.",
    ],
    [
      "address",
      { ...valid, address: "x".repeat(201) },
      "La dirección puede tener hasta 200 caracteres.",
    ],
    [
      "organizationId",
      { ...valid, organizationId: "no-es-uuid" },
      "El comercio no es válido.",
    ],
  ])("rechaza %s inválido", (field, input, message) => {
    expect(errorsOf(createLocationSchema, input)?.[field]).toBe(message);
  });
});

describe("inviteMemberSchema", () => {
  const employee = {
    organizationId: ORG,
    email: "ana@ejemplo.com",
    fullName: "Ana Pérez",
    role: "employee",
    locationIds: [LOC_A],
  };

  it("acepta un employee con un local", () => {
    expect(inviteMemberSchema.parse(employee)).toEqual(employee);
  });

  it("normaliza el email (espacios y mayúsculas) y el nombre", () => {
    const parsed = inviteMemberSchema.parse({
      ...employee,
      email: "  Ana.Perez@Ejemplo.COM ",
      fullName: "  Ana   María  Pérez ",
    });
    expect(parsed.email).toBe("ana.perez@ejemplo.com");
    expect(parsed.fullName).toBe("Ana María Pérez");
  });

  it("acepta un owner sin locales y un manager con varios", () => {
    expect(
      inviteMemberSchema.safeParse({
        ...employee,
        role: "owner",
        locationIds: [],
      }).success,
    ).toBe(true);
    expect(
      inviteMemberSchema.safeParse({
        ...employee,
        role: "manager",
        locationIds: [LOC_A, LOC_B],
      }).success,
    ).toBe(true);
  });

  it("ignora los ids de local repetidos", () => {
    const parsed = inviteMemberSchema.parse({
      ...employee,
      locationIds: [LOC_A, LOC_B, LOC_A],
    });
    expect(parsed.locationIds).toEqual([LOC_A, LOC_B]);
  });

  it.each([["manager"], ["employee"]])(
    "un %s sin locales: pide al menos uno",
    (role) => {
      expect(
        errorsOf(inviteMemberSchema, { ...employee, role, locationIds: [] })
          ?.locationIds,
      ).toBe("Elegí al menos un local.");
    },
  );

  it("un owner con locales: se rechaza", () => {
    expect(
      errorsOf(inviteMemberSchema, {
        ...employee,
        role: "owner",
        locationIds: [LOC_A],
      })?.locationIds,
    ).toBe(
      "El dueño accede a todos los locales: no hace falta elegir ninguno.",
    );
  });

  it.each([
    ["email", { ...employee, email: "" }, "Escribí el email."],
    ["email", { ...employee, email: "ana@" }, "Escribí un email válido."],
    [
      "email",
      { ...employee, email: `${"a".repeat(250)}@ej.com` },
      "El email puede tener hasta 254 caracteres.",
    ],
    [
      "fullName",
      { ...employee, fullName: "  " },
      "Escribí el nombre de la persona.",
    ],
    [
      "fullName",
      { ...employee, fullName: "x".repeat(121) },
      "El nombre puede tener hasta 120 caracteres.",
    ],
    ["role", { ...employee, role: "admin" }, "Elegí un rol."],
    ["role", { ...employee, role: undefined }, "Elegí un rol."],
    [
      "organizationId",
      { ...employee, organizationId: "x" },
      "El comercio no es válido.",
    ],
    [
      "locationIds",
      { ...employee, locationIds: ["no-es-uuid"] },
      "Uno de los locales no es válido.",
    ],
  ])("rechaza %s inválido", (field, input, message) => {
    expect(errorsOf(inviteMemberSchema, input)?.[field]).toBe(message);
  });
});

describe("membershipActionSchema (deshabilitar y reactivar)", () => {
  it("acepta un uuid", () => {
    expect(membershipActionSchema.parse({ membershipId: MEMBERSHIP })).toEqual({
      membershipId: MEMBERSHIP,
    });
  });

  it.each([
    [{ membershipId: "123" }],
    [{ membershipId: "" }],
    [{}],
    [null],
    ["texto"],
  ])("rechaza %j", (input) => {
    expect(membershipActionSchema.safeParse(input).success).toBe(false);
  });

  it("acepta los ids del seed de desarrollo (variante fuera de RFC 4122)", () => {
    const seedId = "00000000-0000-4000-f000-000000000001";
    expect(
      membershipActionSchema.safeParse({ membershipId: seedId }).success,
    ).toBe(true);
  });

  it("no deja pasar campos extra: ni email ni nombre", () => {
    const parsed = membershipActionSchema.parse({
      membershipId: MEMBERSHIP,
      email: "otro@ejemplo.com",
    });
    expect(parsed).toEqual({ membershipId: MEMBERSHIP });
  });
});

describe("resendInvitationSchema", () => {
  it("acepta los dos uuid y descarta email y nombre de la entrada", () => {
    const parsed = resendInvitationSchema.parse({
      organizationId: ORG,
      membershipId: MEMBERSHIP,
      email: "otro@ejemplo.com",
      fullName: "Otra Persona",
    });
    expect(parsed).toEqual({ organizationId: ORG, membershipId: MEMBERSHIP });
  });

  it.each([
    [{ organizationId: ORG }, "membershipId"],
    [{ membershipId: MEMBERSHIP }, "organizationId"],
    [{ organizationId: "x", membershipId: MEMBERSHIP }, "organizationId"],
    [{ organizationId: ORG, membershipId: "x" }, "membershipId"],
  ])("rechaza %j (campo %s)", (input, field) => {
    expect(errorsOf(resendInvitationSchema, input)).toHaveProperty(field);
  });
});

describe("fieldErrorsFromZod", () => {
  it("deja el primer mensaje de cada campo", () => {
    const result = createOrganizationSchema.safeParse({
      name: "",
      slug: "",
      timezone: "x",
    });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(fieldErrorsFromZod(result.error)).toEqual({
      name: "Escribí el nombre del comercio.",
      slug: "Escribí el slug del comercio.",
      timezone: "Elegí una zona horaria de Argentina.",
    });
  });
});
