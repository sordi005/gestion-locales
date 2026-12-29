import { describe, expect, it } from "vitest";

import { cashOpenHref, parseReturnTo } from "../open-href";

describe("parseReturnTo", () => {
  it.each([
    ["vender", "vender"],
    ["Vender", null],
    ["caja", null],
    ["", null],
    [undefined, null],
    ["https://otro-sitio.example", null],
    ["//otro-sitio.example", null],
    ["/l/x/vender", null],
    [["vender", "vender"], null],
  ])("%j → %j", (value, expected) => {
    expect(parseReturnTo(value)).toBe(expected);
  });
});

describe("cashOpenHref", () => {
  it("lleva a la caja del local, con o sin vuelta", () => {
    expect(cashOpenHref("loc-1")).toBe("/l/loc-1/caja");
    expect(cashOpenHref("loc-1", { returnTo: "vender" })).toBe(
      "/l/loc-1/caja?volver=vender",
    );
  });

  it("lo que arma lo entiende la página", () => {
    const url = new URL(
      cashOpenHref("loc-1", { returnTo: "vender" }),
      "http://localhost",
    );
    expect(parseReturnTo(url.searchParams.get("volver"))).toBe("vender");
  });
});
