import { defineConfig, devices } from "@playwright/test";

import { loadLocalEnv } from "./tests/e2e/support/env";

// Los E2E corren contra Supabase local real: las claves y URLs salen de
// `.env.local` (se arma con `scripts/ci/local-supabase-env.ts`). Lo que ya esté
// definido en el proceso (terminal o CI) no se pisa.
loadLocalEnv(".env.local");

// Los tests de `*.api.spec.ts` hablan HTTP con Supabase y no abren navegador:
// solo los corre el proyecto `api`.
const API_SPECS = /.*\.api\.spec\.ts$/;

// Los `*.link.spec.ts` prueban la app con `INVITE_DELIVERY=link` (el modo de staging):
// solo los corre el proyecto `link-mode`, contra un segundo servidor (ver `webServer`).
const LINK_SPECS = /.*\.link\.spec\.ts$/;

// Los `*.setup.ts` ingresan por la UI con cada usuario del seed y guardan su
// `storageState` en `playwright/.auth/`: solo los corre el proyecto `setup`, y
// los proyectos de navegador dependen de él (no se usa `globalSetup` para esto).
const SETUP_FILES = /.*\.setup\.ts$/;

// `PORT` permite correr los E2E cuando el 3000 está ocupado por otra app
// (`next dev` y `next start` también lo leen del entorno).
const PORT = Number(process.env.PORT ?? 3000);
const baseURL = `http://localhost:${PORT}`;

// Segundo servidor, con `INVITE_DELIVERY=link`, para el proyecto `link-mode`. `LINK_PORT`
// permite cambiarlo si el puerto de al lado está ocupado.
const LINK_PORT = Number(process.env.LINK_PORT ?? PORT + 1);
const linkBaseURL = `http://localhost:${LINK_PORT}`;

export default defineConfig({
  testDir: "tests/e2e",
  // Si Supabase local no responde, corta enseguida con un mensaje claro en lugar
  // de fallar test por test.
  globalSetup: "./tests/e2e/global-setup.ts",
  forbidOnly: !!process.env.CI,
  // En local, 3 workers: con los 6 que elige Playwright en una máquina de 12 núcleos,
  // `next dev` (un solo proceso, sin optimizar), GoTrue (bcrypt en cada ingreso) y los
  // navegadores se pisan y cada paso de un test tarda 2 a 5 s (el ingreso y las
  // redirecciones pasan los 5 s de `expect` y los tests quedan intermitentes). Con 3 la
  // corrida completa es hasta más corta. En CI se deja el valor por defecto.
  workers: process.env.CI ? undefined : 3,
  // Aun con 3 workers, en local el ingreso más las dos redirecciones (la acción lleva
  // a `/` y `/` al local) llegan a tardar algo más de 5 s, y los tests que lo afirman
  // con `toHaveURL` fallan de a uno distinto por corrida. Una traza mostró que el
  // local se montaba 65 ms después de que `expect` se rindiera: la app llegaba bien,
  // solo tarde. En CI se sirve el build de producción y alcanzan los 5 s por defecto.
  expect: { timeout: process.env.CI ? 5_000 : 15_000 },
  retries: process.env.CI ? 2 : 0,
  // En CI: anotaciones de GitHub + reporte HTML que se sube como artefacto si falla.
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL,
    trace: "on-first-retry",
    video: "retain-on-failure",
  },
  webServer: [
    {
      // En CI se sirve el build de producción (el job corre `pnpm build` antes).
      command: process.env.CI ? "pnpm start" : "pnpm dev",
      url: baseURL,
      // OJO con `reuseExistingServer` en local: un `pnpm dev` que ya estaba levantado
      // se reutiliza tal cual y NO recibe `E2E_HARNESS`, así que la página de prueba
      // del escáner (`/e2e/escaner`) da 404. Para esos specs, parar el servidor o
      // levantarlo con `E2E_HARNESS=1`.
      reuseExistingServer: !process.env.CI,
      // La entrega de invitaciones de este servidor es por email, como en local.
      env: { E2E_HARNESS: "1", INVITE_DELIVERY: "email" },
      timeout: 120_000,
    },
    {
      // Para el proyecto `link-mode`: la misma app, con la entrega de invitaciones por
      // link. En CI es el mismo build (`INVITE_DELIVERY` se lee al responder); en local
      // `next dev` necesita su propio `distDir`, porque no deja correr dos servidores
      // sobre el mismo `.next`. Los dos servidores arrancan siempre (aunque se corra otro
      // proyecto); un servidor principal reutilizado conserva su propio entorno, así que
      // ahí `INVITE_DELIVERY` NO puede ser `link`. Comparte la base y las cookies de sesión (las cookies no
      // distinguen puertos), así que las sesiones guardadas del `setup` también sirven.
      command: process.env.CI
        ? `pnpm start -p ${LINK_PORT}`
        : `pnpm dev -p ${LINK_PORT}`,
      url: linkBaseURL,
      // Nunca reutiliza un servidor que ya estuviera levantado: uno viejo podría no
      // tener `INVITE_DELIVERY=link` y el proyecto `link-mode` probaría otra cosa.
      reuseExistingServer: false,
      env: {
        E2E_HARNESS: "1",
        INVITE_DELIVERY: "link",
        ...(process.env.CI ? {} : { NEXT_DIST_DIR: ".next-link" }),
      },
      timeout: 120_000,
    },
  ],
  projects: [
    {
      // Ingresa una vez por usuario del seed y guarda las sesiones (solo lectura)
      // que usan los specs con `test.use({ storageState })`.
      name: "setup",
      use: { ...devices["Desktop Chrome"] },
      testMatch: SETUP_FILES,
    },
    {
      // Notebook típica de mostrador. "Solo teclado" es una convención de los
      // tests de este proyecto: se navega con `keyboard`, sin `click`.
      name: "desktop-keyboard",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1366, height: 768 },
      },
      testIgnore: [API_SPECS, LINK_SPECS, SETUP_FILES],
      dependencies: ["setup"],
    },
    {
      name: "mobile",
      use: { ...devices["Pixel 7"] },
      // Sin teclado físico: los tests de teclado corren solo en desktop-keyboard.
      grepInvert: /@keyboard/,
      testIgnore: [API_SPECS, LINK_SPECS, SETUP_FILES],
      dependencies: ["setup"],
    },
    {
      // La app con `INVITE_DELIVERY=link` (segundo servidor): invitaciones por link.
      name: "link-mode",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1366, height: 768 },
        baseURL: linkBaseURL,
      },
      testMatch: LINK_SPECS,
      dependencies: ["setup"],
    },
    {
      // Sin navegador: pruebas por HTTP contra Supabase local (alta cerrada,
      // claims de la sesión, Data API...).
      name: "api",
      testMatch: API_SPECS,
    },
  ],
});
