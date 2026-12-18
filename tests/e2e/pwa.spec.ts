import { accountSheet, openAccountSheet, sidebar } from "./support/shell-ui";
import { storageStateFor } from "./support/storage-state";
import { expect, test } from "./support/tenant-fixture";

// Specs pwa-install y app-shell "Instalar la app". En CI corre contra el build de
// producción (el worker guarda); en local, `next dev` lo registra en modo solo
// paso y la comprobación de la caché queda vacía.

const LOCAL_CENTRO_NORTE = "00000000-0000-4000-b000-000000000001";

type ManifestIcon = { src: string };

test.describe("sin sesión", () => {
  test("el manifest y sus íconos responden sin mandar a /login", async ({
    request,
  }) => {
    const manifest = await request.get("/manifest.webmanifest", {
      maxRedirects: 0,
    });
    expect(manifest.status()).toBe(200);
    const body = await manifest.json();
    expect(body).toMatchObject({ name: "Vendí", display: "standalone" });

    const icons = (body.icons as ManifestIcon[]).map((icon) => icon.src);
    for (const src of [...icons, "/icons/apple-touch-icon.png"]) {
      const icon = await request.get(src, { maxRedirects: 0 });
      expect(icon.status(), src).toBe(200);
      expect(icon.headers()["content-type"], src).toBe("image/png");
    }
  });

  test("/sw.js responde y nunca se guarda en la caché del navegador", async ({
    request,
  }) => {
    const worker = await request.get("/sw.js", { maxRedirects: 0 });

    expect(worker.status()).toBe(200);
    expect(worker.headers()["cache-control"]).toContain("no-store");
    expect(worker.headers()["content-type"]).toContain(
      "application/javascript",
    );
  });

  test("la pantalla de ingreso declara el ícono de iPhone y el color del tema", async ({
    page,
  }) => {
    await page.goto("/login");

    await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute(
      "href",
      /\/icons\/apple-touch-icon\.png/,
    );
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute(
      "content",
      "#2f6b45",
    );
  });
});

test.describe("empleado en su local (employee.norte)", () => {
  test.use({ storageState: storageStateFor("employee.norte") });

  test("el worker queda activo y no guarda páginas ni datos", async ({
    page,
  }) => {
    await page.goto(`/l/${LOCAL_CENTRO_NORTE}`);
    const scope = await page.evaluate(
      async () => (await navigator.serviceWorker.ready).scope,
    );
    expect(new URL(scope).pathname).toBe("/");

    // Segunda vuelta con el worker ya al mando: ahora sí ve los pedidos.
    await page.reload();
    await page.waitForLoadState("networkidle");

    const cached = await page.evaluate(async () => {
      const paths: string[] = [];
      for (const name of await caches.keys()) {
        const keys = await (await caches.open(name)).keys();
        paths.push(...keys.map((request) => new URL(request.url).pathname));
      }
      return paths;
    });
    expect(
      cached.filter(
        (path) =>
          !path.startsWith("/_next/static/") && !path.startsWith("/icons/"),
      ),
    ).toEqual([]);
    // En CI (build de producción) tiene que haber guardado algo: si no, la
    // afirmación de arriba no prueba nada.
    if (process.env.CI) expect(cached.length).toBeGreaterThan(0);
  });

  test("'Instalar la app' abre la ayuda y Escape devuelve el foco", async ({
    page,
    isMobile,
  }) => {
    await page.goto(`/l/${LOCAL_CENTRO_NORTE}`);
    if (isMobile) await openAccountSheet(page);
    const container = isMobile ? accountSheet(page) : sidebar(page);
    const entry = container.getByRole("button", { name: "Instalar la app" });

    await entry.click();
    const dialog = page.getByRole("dialog", { name: "Instalar Vendí" });
    await expect(dialog).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(entry).toBeFocused();
  });
});
