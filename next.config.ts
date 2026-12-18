import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Solo para los E2E en local: `next dev` no deja correr dos servidores sobre el mismo
  // `.next`, y el proyecto `link-mode` necesita uno propio (ver `playwright.config.ts`).
  // Sin `NEXT_DIST_DIR` queda el valor de siempre, también en el build y en producción.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // El service worker (C-35) se pide siempre de nuevo y solo puede usar lo propio.
  // Los headers de seguridad del resto de la app llegan con C-36.
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          {
            key: "Content-Type",
            value: "application/javascript; charset=utf-8",
          },
          {
            key: "Cache-Control",
            value: "no-cache, no-store, must-revalidate",
          },
          {
            key: "Content-Security-Policy",
            value: "default-src 'self'; script-src 'self'",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
