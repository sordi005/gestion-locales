import { describe, expect, it } from "vitest";

import { BRAND_COLORS, PRODUCT_NAME, PRODUCT_TAGLINE } from "../brand";

// DD-37 (nombre y bajada) y colores de la marca elegida por el fundador el
// 2026-12-16 (logo "la caja"), en azul desde el 2026-12-19.

describe("marca", () => {
  it("expone el nombre y la bajada", () => {
    expect(PRODUCT_NAME).toBe("Vendí");
    expect(PRODUCT_TAGLINE).toBe("Ventas, caja y stock para tu kiosco");
  });

  it("expone los colores del manifest en hexadecimal", () => {
    expect(BRAND_COLORS).toEqual({
      theme: "#2554c7",
      background: "#ffffff",
    });
  });
});
