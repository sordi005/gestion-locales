import { describe, expect, it } from "vitest";

import {
  needsWeightConfirmation,
  previewTotalCents,
  readQuantity,
  weightInWords,
} from "../quantity-input";

// Spec pos-sale-screen, "Productos por peso" (RN-CA-10, P3 = A) y cantidad escrita.

describe("readQuantity por peso", () => {
  it.each([
    ["0,250", 250],
    ["0.250", 250],
    ["1", 1_000],
    [",5", 500],
    ["250", 250_000],
    ["0,001", 1],
  ])("%s son %i gramos", (text, milli) => {
    expect(readQuantity(text, "kg")).toEqual({ ok: true, value: milli });
  });

  it.each([
    ["", "Escribí el peso en kilos, por ejemplo 0,250."],
    ["abc", "Escribí el peso en kilos, por ejemplo 0,250."],
    ["0", "El peso tiene que ser mayor a 0."],
    ["-1", "El peso tiene que ser mayor a 0."],
    ["0,2505", "Usá hasta 3 decimales."],
    ["99999999999999", "El peso es demasiado grande."],
  ])("%j no se acepta y dice qué corregir", (text, message) => {
    expect(readQuantity(text, "kg")).toEqual({ ok: false, error: message });
  });
});

describe("readQuantity por unidad", () => {
  it("acepta enteros", () => {
    expect(readQuantity("12", "unit")).toEqual({ ok: true, value: 12_000 });
  });

  it.each([
    ["", "Escribí la cantidad."],
    ["0", "La cantidad tiene que ser mayor a 0."],
    ["1,5", "La cantidad tiene que ser un número entero."],
    ["1,2345", "La cantidad tiene que ser un número entero."],
  ])("%j no se acepta y dice qué corregir", (text, message) => {
    expect(readQuantity(text, "unit")).toEqual({ ok: false, error: message });
  });
});

describe("peso para leer y confirmar", () => {
  it.each([
    [250, "250 g"],
    [1, "1 g"],
    [1_250, "1.250 g"],
    [250_000, "250.000 g"],
  ])("%i milésimas de kilo se leen %s", (milli, text) => {
    expect(weightInWords(milli)).toBe(text);
  });

  it("pide confirmar desde 20 kg", () => {
    expect(needsWeightConfirmation(19_999)).toBe(false);
    expect(needsWeightConfirmation(20_000)).toBe(true);
  });

  it("el total se muestra mientras se escribe; uno imposible no rompe la pantalla", () => {
    expect(previewTotalCents(1_100_000, 250)).toBe(275_000);
    expect(previewTotalCents(99_999_999_999_999, 999_999_999_999)).toBeNull();
  });
});
