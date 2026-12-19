import { describe, expect, it } from "vitest";

import { dbErrorLogFields } from "../db-errors";

// Movidos de `catalog` sin cambios (C-16, tarea 6.1).
describe("dbErrorLogFields: lo único que se loguea", () => {
  it("devuelve tipo de error, código y restricción, nada más", () => {
    const fields = dbErrorLogFields({
      code: "23505",
      message:
        'duplicate key value violates unique constraint "categories_organization_id_lower_name_key"',
      hint: null,
      details: "datos del usuario",
    });

    expect(fields).toStrictEqual({
      errorName: "Object",
      code: "23505",
      constraint: "categories_organization_id_lower_name_key",
    });
  });

  it.each<[string, unknown, string]>([
    ["un Error común", new Error("datos del usuario"), "Error"],
    ["un TypeError", new TypeError("fetch failed: cliente@x.com"), "TypeError"],
    ["un objeto sin clase", { code: "XX000" }, "Object"],
    ["null", null, "unknown"],
    ["un texto", "boom", "unknown"],
  ])(
    "con %s el tipo es el nombre del constructor, no el mensaje",
    (_l, error, name) => {
      const fields = dbErrorLogFields(error);

      expect(fields.errorName).toBe(name);
      expect(JSON.stringify(fields)).not.toMatch(/datos del usuario|cliente@x/);
    },
  );

  it.each<[unknown]>([[null], ["boom"], [{}], [{ code: 7 }]])(
    "con %j devuelve código y restricción nulos",
    (error) => {
      const fields = dbErrorLogFields(error);

      expect(fields.code).toBeNull();
      expect(fields.constraint).toBeNull();
    },
  );

  it("sin restricción en el texto queda nula", () => {
    expect(
      dbErrorLogFields({ code: "XX000", message: "internal error" }),
    ).toStrictEqual({ errorName: "Object", code: "XX000", constraint: null });
  });
});
