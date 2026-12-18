import type { MetadataRoute } from "next";

import {
  BRAND_COLORS,
  PRODUCT_NAME,
  PRODUCT_TAGLINE,
} from "@/shared/lib/brand";

/** Next lo sirve en `/manifest.webmanifest`, sin sesión (ver `src/proxy.ts`). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    // Identidad de la app instalada: técnica y sin tilde (DD-37). No cambiarla.
    id: "/vendi",
    name: PRODUCT_NAME,
    short_name: PRODUCT_NAME,
    description: PRODUCT_TAGLINE,
    start_url: "/",
    scope: "/",
    display: "standalone",
    lang: "es-AR",
    dir: "ltr",
    background_color: BRAND_COLORS.background,
    theme_color: BRAND_COLORS.theme,
    icons: [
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
        // Android la recorta en círculo o gota: el dibujo queda en el centro.
        purpose: "maskable",
      },
    ],
  };
}
