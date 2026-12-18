import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

// Pruebas de concurrencia con dos conexiones reales (C-17, D10): `pnpm test:db:race`.
// Necesitan el Supabase local levantado; por eso NO entran en `pnpm test` ni en
// `pnpm check`. En el CI corren en el job `db`, después de pgTAP. Los archivos
// van de a uno: comparten la base local.
export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    name: "db-race",
    environment: "node",
    include: ["tests/db/**/*.db.test.ts"],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
