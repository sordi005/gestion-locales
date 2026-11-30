import { describe, expect, it } from "vitest";

import { suggestSlug } from "../domain/slug";

// El slug sugerido tiene que pasar el mismo patrón que valida la acción:
// ^[a-z0-9]+(-[a-z0-9]+)*$ y hasta 63 caracteres.
const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

describe("suggestSlug", () => {
  it.each([
    ["Kiosco Norte", "kiosco-norte"],
    ["  Kiosco   Norte  ", "kiosco-norte"],
    ["Almacén Peña", "almacen-pena"],
    ["Ñandú & Hijos", "nandu-hijos"],
    ["Kiosco #1 (Centro)", "kiosco-1-centro"],
    ["Mi---Comercio", "mi-comercio"],
    ["-Kiosco-", "kiosco"],
    ["KIOSCO 24hs", "kiosco-24hs"],
    ["Café ÜBER", "cafe-uber"],
  ])("%j -> %j", (name, expected) => {
    expect(suggestSlug(name)).toBe(expected);
    expect(suggestSlug(name)).toMatch(SLUG_PATTERN);
  });

  it("devuelve vacío cuando el nombre no tiene letras ni números", () => {
    expect(suggestSlug("")).toBe("");
    expect(suggestSlug("   ")).toBe("");
    expect(suggestSlug("¡¡¡---!!!")).toBe("");
  });

  it("corta en 63 caracteres sin dejar un guion al final", () => {
    const long = suggestSlug("a".repeat(100));
    expect(long).toBe("a".repeat(63));

    // El corte cae justo después de un guion: no puede quedar colgado.
    const name = `${"a".repeat(62)} ${"b".repeat(10)}`;
    const cut = suggestSlug(name);
    expect(cut).toBe("a".repeat(62));
    expect(cut.length).toBeLessThanOrEqual(63);
    expect(cut).toMatch(SLUG_PATTERN);
  });
});
