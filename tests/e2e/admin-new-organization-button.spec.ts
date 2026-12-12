import { test } from "@playwright/test";
import type { Locator } from "@playwright/test";

import { expect, hydrated } from "./support/catalog-ui";
import { storageStateFor } from "./support/storage-state";

// Bug de staging (2026-12-10): en PC, un clic en "Nueva organización" apenas cargó
// `/admin/organizaciones` "no hizo nada"; abrir `/admin/organizaciones/nueva` por URL
// sí andaba. Estos tests usan el clic del mouse (`click()`) y el toque (`tap()`) de
// verdad, sin el `press` de los otros specs (que espera a que React hidrate antes de
// tocar). La sesión guardada del admin es de solo lectura: acá nada se crea.

const LIST_PATH = "/admin/organizaciones";
const NEW_PATH = "/admin/organizaciones/nueva";

/** Un clic de mouse en PC, un toque en celular. */
async function activate(target: Locator, isMobile: boolean): Promise<void> {
  if (isMobile) {
    await target.tap();
  } else {
    await target.click();
  }
}

test.describe('super-admin: botón "Nueva organización"', () => {
  test.use({ storageState: storageStateFor("admin") });
  // `next dev` compila cada pantalla la primera vez.
  test.describe.configure({ timeout: 120_000 });

  test("un clic apenas se ve el botón lleva al formulario", async ({
    page,
    isMobile,
  }) => {
    // Sin esperar a `load` ni a que React hidrate: como la persona que toca enseguida.
    await page.goto(LIST_PATH, { waitUntil: "commit" });
    const button = page.getByRole("link", { name: "Nueva organización" });
    await activate(button, isMobile);

    await expect(page).toHaveURL(NEW_PATH);
    await expect(
      page.getByRole("heading", { level: 1, name: "Nueva organización" }),
    ).toBeVisible();
  });

  test("si el servidor tarda, el botón avisa enseguida que está abriendo", async ({
    page,
    isMobile,
  }) => {
    await page.goto(LIST_PATH);
    const button = await hydrated(
      page.getByRole("link", { name: "Nueva organización" }),
    );

    // Se frena la respuesta del servidor para la pantalla nueva (las requests RSC
    // de la navegación del cliente, que llevan el header `rsc`), como pasa en
    // staging con la función de Vercel en frío.
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(
      (url) => url.pathname === NEW_PATH,
      async (route) => {
        if (route.request().headers()["rsc"] !== undefined) {
          await held;
        }
        await route.fallback();
      },
    );

    await activate(button, isMobile);

    // Mientras espera, el botón muestra que está abriendo (no queda "muerto").
    await expect(button).toContainText("Abriendo", { timeout: 2_000 });
    await expect(page).toHaveURL(LIST_PATH);

    release();
    await expect(page).toHaveURL(NEW_PATH);
    await expect(
      page.getByRole("heading", { level: 1, name: "Nueva organización" }),
    ).toBeVisible();
  });
});
