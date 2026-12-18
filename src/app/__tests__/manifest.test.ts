import { describe, expect, it } from "vitest";

import manifest from "@/app/manifest";
import {
  BRAND_COLORS,
  PRODUCT_NAME,
  PRODUCT_TAGLINE,
} from "@/shared/lib/brand";

// Spec pwa-install "Manifest de la app instalable".

describe("manifest", () => {
  it("toma nombre, bajada y colores de la marca", () => {
    expect(manifest()).toMatchObject({
      name: PRODUCT_NAME,
      short_name: PRODUCT_NAME,
      description: PRODUCT_TAGLINE,
      background_color: BRAND_COLORS.background,
      theme_color: BRAND_COLORS.theme,
    });
  });

  it("abre como app propia desde la raíz, con identidad técnica sin tilde", () => {
    expect(manifest()).toMatchObject({
      id: "/vendi",
      start_url: "/",
      scope: "/",
      display: "standalone",
      lang: "es-AR",
      dir: "ltr",
    });
  });

  it("declara los íconos de 192, 512 y 512 maskable", () => {
    expect(manifest().icons).toEqual([
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ]);
  });
});
