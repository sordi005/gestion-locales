import type { Locator } from "@playwright/test";

import { expect, seedProduct } from "./support/catalog-ui";
import {
  CODES,
  addByCode,
  button,
  codeField,
  enterSale,
  lineQuantity,
  saleLine,
  saleLines,
  saleShop,
  saleTotal,
  savedSaleId,
  savedSales,
  seedSaleProducts,
} from "./support/sale-ui";
import { bottomNav, logOutThroughShell } from "./support/shell-ui";
import { storageStateFor } from "./support/storage-state";
import { test } from "./support/tenant-fixture";
import { readerBurst } from "./support/usb-reader";

// La pantalla de venta contra la base real (C-19). La cámara está en `sale-camera.spec.ts`.

test.describe.configure({ timeout: 90_000 });

const NO_CASH = "No hay una caja abierta en este local";
const ELSEWHERE = "La venta está abierta en otra pestaña.";

test.describe("venta", () => {
  test(
    "PC, solo teclado: 3 productos, cantidad, quitar, buscar, cobrar y cancelar",
    { tag: "@keyboard" },
    async ({ page, tenant, admin }, testInfo) => {
      const { person, url } = await saleShop(admin, tenant);
      await seedSaleProducts(admin, tenant.organization.id);
      await enterSale(page, person, url);
      // El foco ya está en el campo del código: no hace falta tocar nada.
      await expect(codeField(page)).toBeFocused();

      const startedAt = Date.now();
      await readerBurst(page, CODES.alfajor);
      await expect(saleLines(page)).toHaveCount(1);
      await readerBurst(page, CODES.agua);
      await expect(saleLines(page)).toHaveCount(2);
      await readerBurst(page, CODES.yerba);
      await expect(saleLines(page)).toHaveCount(3);
      testInfo.annotations.push({
        type: "tiempo",
        description: `3 productos en ${Date.now() - startedAt} ms (informativo)`,
      });
      await expect(saleTotal(page)).toContainText("7.700,00");

      // La última agregada es la elegida.
      await page.keyboard.press("+");
      await expect(lineQuantity(page, "Yerba suave")).toHaveText("2");
      await expect(codeField(page)).toHaveValue("");
      await expect(saleTotal(page)).toContainText("12.900,00");
      await page.keyboard.press("ArrowUp");
      await page.keyboard.press("Delete");
      await expect(saleLine(page, "Agua mineral")).toHaveCount(0);
      await expect(saleTotal(page)).toContainText("11.900,00");

      await page.keyboard.press("F2");
      await expect(page.getByLabel("Nombre o código")).toBeFocused();
      await page.keyboard.type("queso");
      await expect(page.getByRole("option")).toHaveCount(1);
      await page.keyboard.press("Enter");
      await expect(page.getByLabel("Peso en kilos")).toBeFocused();
      await page.keyboard.type("0,250");
      await expect(page.getByRole("dialog")).toContainText("2.750,00");
      await page.keyboard.press("Enter");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(saleTotal(page)).toContainText("14.650,00");
      await expect(codeField(page)).toBeFocused();

      await page.keyboard.press("F9");
      await expect(page.getByRole("region", { name: "Cobro" })).toBeFocused();
      await expect(saleLines(page)).toHaveCount(3);
      await page.keyboard.press("Escape");
      await expect(codeField(page)).toBeFocused();
      await expect(saleLines(page)).toHaveCount(3);

      await page.keyboard.press("Escape");
      await expect(button(page, "Seguir con la venta")).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(button(page, "Sí, cancelar la venta")).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(saleLines(page)).toHaveCount(0);
      await expect(codeField(page)).toBeFocused();
    },
  );

  test("un producto en $ 0: el empleado pone el precio y queda guardado", async ({
    page,
    tenant,
    admin,
  }) => {
    const { person, url } = await saleShop(admin, tenant);
    const product = await seedProduct(admin, tenant.organization.id, {
      name: "Turrón de prueba",
      salePrice: 0,
      barcode: CODES.alfajor,
    });
    await enterSale(page, person, url);

    await codeField(page).fill(CODES.alfajor);
    await codeField(page).press("Enter");
    const sheet = page.getByRole("dialog");
    await sheet.getByLabel("Precio").fill("850");
    await sheet.getByRole("button", { name: "Guardar" }).click();

    await expect(sheet).toHaveCount(0);
    await expect(saleLine(page, "Turrón de prueba")).toHaveCount(1);
    await expect(saleTotal(page)).toContainText("850,00");
    await expect(page.getByText(/no quedó guardado/)).toHaveCount(0);

    const stored = await admin
      .from("products")
      .select("sale_price")
      .eq("id", product.id)
      .single();
    expect(stored.data?.sale_price).toBe(850);
    const history = await admin
      .from("price_changes")
      .select("old_price, new_price, source, changed_by")
      .eq("product_id", product.id)
      .not("old_price", "is", null);
    expect(history.data).toEqual([
      {
        old_price: 0,
        new_price: 850,
        source: "sale_counter",
        changed_by: person.id,
      },
    ]);
  });

  test("recargar conserva la venta con el mismo id", async ({
    page,
    tenant,
    admin,
  }) => {
    const { person, url } = await saleShop(admin, tenant);
    await seedSaleProducts(admin, tenant.organization.id);
    await enterSale(page, person, url);
    await addByCode(page, CODES.alfajor, "Alfajor triple");
    await addByCode(page, CODES.agua, "Agua mineral");
    const id = await savedSaleId(page, person, 2);

    await page.reload();

    await expect(saleLines(page)).toHaveCount(2);
    await expect(saleTotal(page)).toContainText("2.500,00");
    await addByCode(page, CODES.yerba, "Yerba suave");
    expect(await savedSaleId(page, person, 3)).toBe(id);
  });

  test("dos pestañas: la segunda avisa y, si la toma, la primera la suelta", async ({
    page,
    context,
    tenant,
    admin,
  }) => {
    const { person, url } = await saleShop(admin, tenant);
    await seedSaleProducts(admin, tenant.organization.id);
    await enterSale(page, person, url);
    await addByCode(page, CODES.alfajor, "Alfajor triple");
    const id = await savedSaleId(page, person, 1);

    const second = await context.newPage();
    await second.goto(url);
    await expect(second.getByText(ELSEWHERE)).toBeVisible();
    await button(second, "Usar acá").click();

    await expect(saleLine(second, "Alfajor triple")).toHaveCount(1);
    await expect(page.getByText(ELSEWHERE)).toBeVisible();
    await addByCode(second, CODES.agua, "Agua mineral");
    expect(await savedSaleId(second, person, 2)).toBe(id);
  });

  test("otra persona en el mismo navegador no ve la venta, y la primera la recupera al volver a ingresar", async ({
    page,
    context,
    tenant,
    admin,
  }) => {
    const { location, person, url } = await saleShop(admin, tenant);
    await seedSaleProducts(admin, tenant.organization.id);
    const other = await tenant.addMember({
      role: "employee",
      locations: [location],
      fullName: "Beto Prueba",
    });
    await enterSale(page, person, url);
    await addByCode(page, CODES.alfajor, "Alfajor triple");
    const id = await savedSaleId(page, person, 1);

    // La sesión se vence: nadie tocó "Cerrar sesión".
    await context.clearCookies();
    await enterSale(page, other, url);
    await expect(codeField(page)).toBeEnabled();
    await expect(saleLines(page)).toHaveCount(0);

    await context.clearCookies();
    await enterSale(page, person, url);
    await expect(saleLine(page, "Alfajor triple")).toHaveCount(1);
    expect(await savedSaleId(page, person, 1)).toBe(id);
  });

  test("cerrar sesión con una venta cargada avisa; al confirmar no queda guardada", async ({
    page,
    isMobile,
    tenant,
    admin,
  }) => {
    const { person, url } = await saleShop(admin, tenant);
    await seedSaleProducts(admin, tenant.organization.id);
    await enterSale(page, person, url);
    await addByCode(page, CODES.alfajor, "Alfajor triple");
    await savedSaleId(page, person, 1);

    await logOutThroughShell(page, { isMobile });
    const warning = page.getByRole("alertdialog");
    await expect(warning).toContainText("Hay una venta sin cobrar");
    await warning.getByRole("button", { name: "Volver" }).click();
    await expect(warning).toHaveCount(0);
    await expect(page).toHaveURL(url);
    expect(await savedSales(page)).toHaveLength(1);

    if (isMobile) await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await logOutThroughShell(page, { isMobile });
    await warning.getByRole("button", { name: "Cerrar sesión" }).click();
    await expect(page).toHaveURL("/login");
    expect(await savedSales(page)).toEqual([]);
  });

  test("sin conexión se sigue armando la venta", async ({
    page,
    context,
    tenant,
    admin,
  }) => {
    const { person, url } = await saleShop(admin, tenant);
    await seedSaleProducts(admin, tenant.organization.id);
    await enterSale(page, person, url);
    await expect(page.getByText("En línea")).toBeVisible();
    // La búsqueda lee solo la copia del dispositivo: si lo encuentra, ya se bajó.
    await button(page, "Buscar").click();
    await page.getByLabel("Nombre o código").fill("agua");
    await expect(page.getByRole("option")).toHaveCount(1);
    await button(page, "Cancelar").click();

    await context.setOffline(true);
    await expect(
      page.getByText("Sin conexión: podés armar la venta"),
    ).toBeVisible();
    await addByCode(page, CODES.agua, "Agua mineral");
    await expect(saleTotal(page)).toContainText("1.000,00");
    await savedSaleId(page, person, 1);

    await context.setOffline(false);
    await expect(page.getByText("En línea")).toBeVisible();
    await expect(saleLines(page)).toHaveCount(1);
  });
});

test.describe("sin caja abierta", () => {
  test("lo dice, lleva a abrirla y vuelve solo a la venta", async ({
    page,
    tenant,
    admin,
  }) => {
    const { location, person, url } = await saleShop(admin, tenant, {
      cash: false,
    });
    await enterSale(page, person, url);
    await expect(page.getByText(NO_CASH)).toBeVisible();
    await expect(codeField(page)).toHaveCount(0);

    await page.getByRole("link", { name: "Abrir la caja" }).click();
    await expect(page).toHaveURL(`/l/${location.id}/caja?volver=vender`);
    await page.getByLabel("Monto inicial").fill("5000");
    await button(page, "Abrir la caja").click();

    await expect(page).toHaveURL(url);
    await expect(codeField(page)).toBeEnabled();
    await expect(page.getByText(/^Caja abierta desde/)).toBeVisible();
  });

  test.describe("local de Sur del seed", () => {
    test.use({ storageState: storageStateFor("employee.sur") });

    test("no deja vender", async ({ page }) => {
      await page.goto("/");
      await expect(page).toHaveURL(/\/vender$/);
      await expect(page.getByText(NO_CASH)).toBeVisible();
      await expect(button(page, "Cobrar")).toHaveCount(0);
    });
  });
});

test("cuenta suspendida: ni escáner ni cobro", async ({
  page,
  tenant,
  admin,
}) => {
  const { person, url } = await saleShop(admin, tenant);
  await tenant.setOrganizationStatus("suspended");
  await enterSale(page, person, url);
  await expect(page.getByText("No se pueden cargar ventas")).toBeVisible();
  await expect(codeField(page)).toHaveCount(0);
  await expect(button(page, "Cobrar")).toHaveCount(0);
});

test("celular de 360 px: buscar, peso e ítem manual entran en el ancho, con botones de 44 px y el total a la vista", async ({
  page,
  isMobile,
  tenant,
  admin,
}) => {
  test.skip(!isMobile, "es del celular");
  const WIDTH = 360;
  await page.setViewportSize({ width: WIDTH, height: 740 });
  const { person, url } = await saleShop(admin, tenant, { role: "owner" });
  await seedSaleProducts(admin, tenant.organization.id);
  await enterSale(page, person, url);
  await expect(codeField(page)).toBeEnabled();
  // En el celular el teclado no se abre solo.
  await expect(codeField(page)).not.toBeFocused();

  const fits = async (scope: Locator) => {
    await scope.evaluate((el) =>
      Promise.all(el.getAnimations().map((animation) => animation.finished)),
    );
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(WIDTH);
    for (const target of await scope.locator("button, a, input").all()) {
      if (!(await target.isVisible())) continue;
      const box = await target.boundingBox();
      const label = (await target.evaluate((el) => el.outerHTML)).slice(0, 200);
      expect(box?.height, label).toBeGreaterThanOrEqual(44);
      expect(box!.x, label).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width, label).toBeLessThanOrEqual(WIDTH);
    }
  };
  const main = page.getByRole("main");
  await fits(main);
  await fits(bottomNav(page));
  for (const name of ["Vender", "Caja", "Productos"]) {
    await expect(bottomNav(page).getByRole("link", { name })).toBeVisible();
  }
  for (const name of ["Más", "Cuenta"]) {
    await expect(bottomNav(page).getByRole("button", { name })).toBeVisible();
  }

  const dialog = page.getByRole("dialog");
  await button(page, "Buscar").click();
  await page.getByLabel("Nombre o código").fill("queso");
  await expect(page.getByRole("option")).toHaveCount(1);
  await fits(dialog);
  await page.getByRole("option").click();
  await page.getByLabel("Peso en kilos").fill("0,250");
  await fits(dialog);
  await dialog.getByRole("button", { name: "Agregar" }).click();
  await expect(saleTotal(page)).toContainText("2.750,00");

  // Varias líneas con nombres largos: la lista pasa el alto de la pantalla.
  for (let i = 1; i <= 8; i += 1) {
    await button(page, "Ítem manual").click();
    await page
      .getByLabel("Descripción")
      .fill(`Fotocopias doble faz a color tamaño oficio, juego número ${i}`);
    await page.getByLabel("Importe", { exact: true }).fill("123456,78");
    if (i === 1) await fits(dialog);
    await dialog.getByRole("button", { name: "Agregar" }).click();
    await expect(saleLines(page)).toHaveCount(i + 1);
  }
  await fits(main);

  // El total y "Cobrar" quedan enteros arriba de la barra, arriba y abajo de la lista.
  for (const position of ["top", "bottom"] as const) {
    await page.evaluate((to) => {
      window.scrollTo(0, to === "top" ? 0 : document.body.scrollHeight);
    }, position);
    await expect(saleTotal(page)).toBeInViewport({ ratio: 1 });
    await expect(button(page, "Cobrar")).toBeInViewport({ ratio: 1 });
    const bar = await bottomNav(page).boundingBox();
    const pay = await button(page, "Cobrar").boundingBox();
    expect(pay!.y + pay!.height).toBeLessThanOrEqual(bar!.y);
  }
});
