// Zonas horarias que ofrece el alta de una organización: las de Argentina
// (IANA `America/Argentina/*`). Módulo puro.

export const ARGENTINA_TIMEZONES = [
  "America/Argentina/Buenos_Aires",
  "America/Argentina/Catamarca",
  "America/Argentina/Cordoba",
  "America/Argentina/Jujuy",
  "America/Argentina/La_Rioja",
  "America/Argentina/Mendoza",
  "America/Argentina/Rio_Gallegos",
  "America/Argentina/Salta",
  "America/Argentina/San_Juan",
  "America/Argentina/San_Luis",
  "America/Argentina/Tucuman",
  "America/Argentina/Ushuaia",
] as const;

export type ArgentinaTimezone = (typeof ARGENTINA_TIMEZONES)[number];

/** El piloto es en Mendoza. */
export const DEFAULT_TIMEZONE: ArgentinaTimezone = "America/Argentina/Mendoza";

/** "America/Argentina/La_Rioja" → "La Rioja" (lo que ve la persona en el selector). */
export function timezoneLabel(timezone: string): string {
  const city = timezone.split("/").pop() ?? timezone;
  return city.replaceAll("_", " ");
}
