import { EAN13_FIXTURE_PATH } from "./global-setup";
import { expect } from "./support/catalog-ui";
import {
  button,
  enterSale,
  lineQuantity,
  saleLines,
  saleShop,
  saleTotal,
  seedSaleProducts,
} from "./support/sale-ui";
import { test } from "./support/tenant-fixture";

// La venta con la cámara del celular (C-19), con el video falso de C-10: muestra dos
// códigos, con un vacío entre los dos, y vuelve a empezar. Es un archivo aparte porque
// `launchOptions` es del navegador entero.

test.describe.configure({ timeout: 90_000 });
test.use({
  permissions: ["camera"],
  launchOptions: {
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      `--use-file-for-fake-video-capture=${EAN13_FIXTURE_PATH}`,
    ],
  },
});

test.beforeEach(({}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "la cámara es del celular");
});

test("celular de 360 px: la cámara carga los productos y volver a mostrarlos suma", async ({
  page,
  tenant,
  admin,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const { person, url } = await saleShop(admin, tenant);
  await seedSaleProducts(admin, tenant.organization.id);
  await enterSale(page, person, url);

  await button(page, "Escanear con la cámara").click();

  await expect(saleLines(page)).toHaveCount(2);
  await expect(saleTotal(page)).toBeInViewport({ ratio: 1 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(360);
  // La vuelta siguiente del video los muestra de nuevo: misma línea, una unidad más.
  await expect
    .poll(async () =>
      Number(await lineQuantity(page, "Alfajor triple").textContent()),
    )
    .toBeGreaterThanOrEqual(2);
  await expect(saleLines(page)).toHaveCount(2);
});
