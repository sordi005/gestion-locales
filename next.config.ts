import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Solo para los E2E en local: `next dev` no deja correr dos servidores sobre el mismo
  // `.next`, y el proyecto `link-mode` necesita uno propio (ver `playwright.config.ts`).
  // Sin `NEXT_DIST_DIR` queda el valor de siempre, también en el build y en producción.
  distDir: process.env.NEXT_DIST_DIR || ".next",
};

export default nextConfig;
