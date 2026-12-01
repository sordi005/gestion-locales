import { describe, expect, it } from "vitest";

import {
  AUDIT_NOT_RECORDED_MESSAGE,
  errorLogFields,
  INVALID_DELIVERY_CONFIG_MESSAGE,
  MEMBERSHIP_ALREADY_ACTIVE_MESSAGE,
  MEMBERSHIP_ALREADY_DISABLED_MESSAGE,
  mapAdminDbError,
  mapAuthFailure,
  pendingDeliveryFailureMessage,
  PREVIOUS_LINK_INVALID_MESSAGE,
  resendDecisionMessage,
} from "../domain/errors";

const GENERIC = "No se pudo completar. Probá de nuevo en un momento.";

function pgError(code: string, message = "texto interno de postgres"): unknown {
  return { code, message, details: "detalle interno", hint: "pista interna" };
}

describe("mapAdminDbError", () => {
  it.each([
    ["organization", "23505", "Ese slug ya está en uso."],
    [
      "location",
      "23505",
      "Ya existe un local con ese nombre en este comercio.",
    ],
    [
      "membership",
      "23505",
      "Esa persona ya es parte de este comercio. Si está deshabilitada, reactivala desde el equipo.",
    ],
    [
      "invitation",
      "23505",
      "Esa persona ya es parte de este comercio. Si está deshabilitada, reactivala desde el equipo.",
    ],
    ["invitation", "P0002", "El comercio no existe."],
    [
      "invitation",
      "55000",
      "El comercio no está activo: no se puede sumar gente.",
    ],
    [
      "invitation",
      "23503",
      "Alguno de los locales no es de este comercio o no está activo.",
    ],
    ["invitation", "22023", "Revisá el rol y los locales elegidos."],
    ["membership", "55000", GENERIC],
    ["organization", "22023", "La zona horaria no es válida."],
    ["membership", "22023", "Revisá el rol y los locales elegidos."],
    ["location", "22023", "Revisá los datos marcados."],
    [
      "organization",
      "23514",
      "Revisá los datos marcados: alguno supera su límite.",
    ],
    [
      "membership",
      "23503",
      "Alguno de los locales no es de este comercio o no está activo.",
    ],
    ["location", "23503", GENERIC],
    ["organization", "42501", "No tenés permiso para hacer esto."],
    ["membership", "42501", "No tenés permiso para hacer esto."],
    ["membership", "P0002", "No se encontró la membresía."],
    ["organization", "XX000", GENERIC],
  ] as const)("%s + %s -> %s", (operation, code, message) => {
    expect(mapAdminDbError(pgError(code), operation).message).toBe(message);
  });

  it("marca el campo cuando el error es de un campo conocido", () => {
    expect(
      mapAdminDbError(pgError("23505"), "organization").fieldErrors,
    ).toEqual({ slug: "Ese slug ya está en uso." });
    expect(mapAdminDbError(pgError("23505"), "location").fieldErrors).toEqual({
      name: "Ya existe un local con ese nombre en este comercio.",
    });
    expect(
      mapAdminDbError(pgError("22023"), "organization").fieldErrors,
    ).toEqual({ timezone: "La zona horaria no es válida." });
  });

  it.each([
    [null],
    [undefined],
    ["boom"],
    [new Error("boom")],
    [{ code: 23505 }],
    [{}],
  ])("una falla sin SQLSTATE (%j) es genérica", (error) => {
    expect(mapAdminDbError(error, "organization").message).toBe(GENERIC);
  });

  it("nunca devuelve el texto, el detalle ni la pista de Postgres", () => {
    for (const code of [
      "23505",
      "22023",
      "23514",
      "23503",
      "42501",
      "P0002",
      "XX",
    ]) {
      const text = JSON.stringify(mapAdminDbError(pgError(code), "membership"));
      expect(text).not.toContain("interno");
    }
  });
});

describe("mapAuthFailure", () => {
  it.each([
    [
      "invite",
      "email_exists",
      "Esa persona ya tiene cuenta. Probá de nuevo para sumarla al comercio.",
    ],
    [
      "invite",
      "rate_limited",
      "Se mandaron demasiados emails: probá de nuevo en un rato.",
    ],
    [
      "invite",
      "failed",
      "No se pudo mandar la invitación. Probá de nuevo en un momento.",
    ],
    ["resend", "email_exists", resendDecisionMessage("already-accepted")],
    [
      "resend",
      "rate_limited",
      "Se mandaron demasiados emails: probá de nuevo en un rato.",
    ],
    [
      "resend",
      "failed",
      "No se pudo mandar la invitación. Probá de nuevo en un momento.",
    ],
  ] as const)("%s + %s", (operation, reason, message) => {
    expect(mapAuthFailure(reason, operation)).toBe(message);
  });
});

describe("resendDecisionMessage", () => {
  it.each([
    ["not-found", "La membresía no existe."],
    [
      "disabled",
      "Esta membresía está deshabilitada: reactivala antes de reenviar la invitación.",
    ],
    [
      "already-accepted",
      "Esa persona ya aceptó la invitación y entra con su contraseña. Si se la olvidó, que use “¿Olvidaste tu contraseña?”.",
    ],
  ] as const)("%s", (decision, message) => {
    expect(resendDecisionMessage(decision)).toBe(message);
  });
});

describe("mensajes fijos", () => {
  it("reactivar, deshabilitar, configuración y auditoría", () => {
    expect(MEMBERSHIP_ALREADY_ACTIVE_MESSAGE).toBe(
      "La membresía no existe o ya estaba activa.",
    );
    expect(MEMBERSHIP_ALREADY_DISABLED_MESSAGE).toBe(
      "La membresía no existe o ya estaba deshabilitada.",
    );
    expect(INVALID_DELIVERY_CONFIG_MESSAGE).toBe(
      "La configuración de invitaciones es inválida.",
    );
    expect(AUDIT_NOT_RECORDED_MESSAGE).toBe(
      "La invitación salió pero no quedó registrada en la auditoría.",
    );
  });
});

describe("errorLogFields", () => {
  it("deja solo el tipo y el SQLSTATE, nunca el mensaje", () => {
    expect(errorLogFields({ code: "23505", message: "dato secreto" })).toEqual({
      type: "object",
      code: "23505",
    });
    expect(errorLogFields(new TypeError("dato secreto"))).toEqual({
      type: "TypeError",
      code: null,
    });
  });
});

describe("entrega a una cuenta pendiente", () => {
  it("avisa que la persona ya está en el equipo y manda a reenviar", () => {
    expect(PREVIOUS_LINK_INVALID_MESSAGE).toBe("El link anterior ya no sirve.");
    expect(pendingDeliveryFailureMessage("rate_limited")).toBe(
      "Se mandaron demasiados emails: probá de nuevo en un rato. La persona ya quedó en el equipo: usá “Reenviar invitación”.",
    );
    expect(pendingDeliveryFailureMessage("failed")).toContain(
      "No se pudo mandar la invitación.",
    );
    expect(pendingDeliveryFailureMessage("failed")).toContain(
      "Reenviar invitación",
    );
  });
});
