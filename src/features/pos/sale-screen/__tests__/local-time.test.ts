import { describe, expect, it } from "vitest";

import { localTimeLabel } from "../local-time";

const ZONE = "America/Argentina/Mendoza";

describe("localTimeLabel", () => {
  it("de hoy, solo la hora del local", () => {
    expect(
      localTimeLabel(
        new Date("2026-12-28T11:15:00Z"),
        new Date("2026-12-29T02:00:00Z"), // 23:00 del 28 en Mendoza
        ZONE,
      ),
    ).toBe("08:15");
  });

  it("de otro día, con la fecha", () => {
    expect(
      localTimeLabel(
        new Date("2026-12-28T11:15:00Z"),
        new Date("2026-12-29T03:30:00Z"),
        ZONE,
      ),
    ).toBe("28/12/2026 08:15");
  });
});
