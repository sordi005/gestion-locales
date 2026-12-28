import { describe, expect, it } from "vitest";

import { splitBottomBar } from "../bottom-bar";
import type { SectionKey } from "../navigation";

const split = (...keys: SectionKey[]) => {
  const { bar, more } = splitBottomBar(
    keys.map((key) => ({ key, label: key, href: `/${key}` })),
  );
  return [bar.map((s) => s.key), more.map((s) => s.key)];
};

describe("splitBottomBar (C-22, D13)", () => {
  it("hasta cuatro secciones van todas, en su orden", () => {
    expect(split()).toEqual([[], []]);
    expect(split("inicio", "productos", "caja", "catalogo")).toEqual([
      ["inicio", "productos", "caja", "catalogo"],
      [],
    ]);
  });

  it("con cinco: Vender, Caja y Productos a un toque; el resto en Más", () => {
    expect(split("inicio", "vender", "productos", "caja", "catalogo")).toEqual([
      ["vender", "caja", "productos"],
      ["inicio", "catalogo"],
    ]);
  });

  it("si falta una preferida, entra la siguiente del registro", () => {
    expect(split("inicio", "productos", "caja", "ventas", "catalogo")).toEqual([
      ["caja", "productos", "inicio"],
      ["ventas", "catalogo"],
    ]);
    expect(
      split(
        "catalogo",
        "precios",
        "proveedores",
        "importaciones",
        "estadisticas",
      ),
    ).toEqual([
      ["catalogo", "precios", "proveedores"],
      ["importaciones", "estadisticas"],
    ]);
  });
});
