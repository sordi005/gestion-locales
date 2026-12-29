import { formatLocalDateTime, toLocalDate } from "@/shared/lib/dates";

/** "08:15", o "27/12/2026 08:15" si no es de hoy. En la hora del local, no del aparato. */
export function localTimeLabel(
  instant: Date,
  now: Date,
  timeZone: string,
): string {
  const full = formatLocalDateTime(instant, timeZone);
  return toLocalDate(instant, timeZone) === toLocalDate(now, timeZone)
    ? full.slice(-5)
    : full;
}
