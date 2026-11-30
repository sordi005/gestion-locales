import { describe, expect, it } from "vitest";

import {
  ARGENTINA_TIMEZONES,
  DEFAULT_TIMEZONE,
  timezoneLabel,
} from "../domain/timezones";

describe("zonas horarias de Argentina", () => {
  it("Mendoza es la zona por defecto y está en la lista", () => {
    expect(DEFAULT_TIMEZONE).toBe("America/Argentina/Mendoza");
    expect(ARGENTINA_TIMEZONES).toContain(DEFAULT_TIMEZONE);
  });

  it("todas son America/Argentina/* y no se repiten", () => {
    for (const zone of ARGENTINA_TIMEZONES) {
      expect(zone.startsWith("America/Argentina/")).toBe(true);
    }
    expect(new Set(ARGENTINA_TIMEZONES).size).toBe(ARGENTINA_TIMEZONES.length);
  });

  it("todas son zonas IANA que el motor de fechas reconoce", () => {
    for (const zone of ARGENTINA_TIMEZONES) {
      expect(
        () => new Intl.DateTimeFormat("es-AR", { timeZone: zone }),
      ).not.toThrow();
    }
  });

  it("incluye Buenos Aires y no incluye zonas de otros países", () => {
    expect(ARGENTINA_TIMEZONES).toContain("America/Argentina/Buenos_Aires");
    expect(ARGENTINA_TIMEZONES).not.toContain("America/Santiago");
  });
});

describe("timezoneLabel", () => {
  it.each([
    ["America/Argentina/Mendoza", "Mendoza"],
    ["America/Argentina/La_Rioja", "La Rioja"],
    ["America/Argentina/Buenos_Aires", "Buenos Aires"],
    ["Sin_barra", "Sin barra"],
  ])("%s → %s", (zone, label) => {
    expect(timezoneLabel(zone)).toBe(label);
  });
});
