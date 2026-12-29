import { describe, expect, it } from "vitest";

import { searchSuppliers } from "../supplier-search";

const names = [
  "Distribuidora Sur",
  "Arcor",
  "Lácteos del Este",
  "Panificadora Ñuñoa",
  "La Serenísima",
];
const SUPPLIERS = names.map((name, i) => ({ id: `p${i}`, name }));
const search = (query: string) => {
  const { matches, canAdd } = searchSuppliers(SUPPLIERS, query);
  return [matches.map((s) => s.name), canAdd] as const;
};

describe("searchSuppliers", () => {
  it.each([
    ["sur", ["Distribuidora Sur"], true],
    ["LACTEOS", ["Lácteos del Este"], true],
    ["nunoa", ["Panificadora Ñuñoa"], true],
    // Parecido: lo escrito contiene el nombre que ya está.
    ["Distribuidora Sur SRL", ["Distribuidora Sur"], true],
    ["este lact", ["Lácteos del Este"], true],
    ["Quilmes", [], true],
  ])("%s", (query, matches, canAdd) => {
    expect(search(query)).toEqual([matches, canAdd]);
  });

  it.each(["distribuidora súr", "  DISTRIBUIDORA   SUR "])(
    "%j ya existe: se ofrece y no se puede agregar otra vez",
    (query) => {
      expect(search(query)).toEqual([["Distribuidora Sur"], false]);
    },
  );

  it("el que se llama exactamente así va primero", () => {
    const { matches } = searchSuppliers(
      ["Alimentos Sur", "Distribuidora Sur", "Sur"].map((name) => ({
        id: name,
        name,
      })),
      "sur",
    );
    expect(matches[0]?.name).toBe("Sur");
  });

  it("sin escribir nada muestra todos y no ofrece agregar", () => {
    expect(search("  ")).toEqual([names, false]);
  });

  it("un nombre solo de signos se puede agregar sin parecerse a todos", () => {
    expect(search("++")).toEqual([[], true]);
  });
});
