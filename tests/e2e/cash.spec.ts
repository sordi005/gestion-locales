import type { Browser, Locator, Page } from "@playwright/test";

import {
  apiAs,
  button,
  enterCash,
  fitsPhone,
  hasAmount,
  movements,
  openCash,
  openSessionId,
  opened,
  sell,
  shopWith,
  tabTo,
} from "./support/cash-ui";
import { expect } from "./support/catalog-ui";
import { bottomNav } from "./support/shell-ui";
import { test } from "./support/tenant-fixture";
import type { TenantMember } from "./support/tenant-fixture";

// La pantalla de caja contra la base real (C-22). Cada test usa su tenant descartable.

test.describe("caja", () => {
  test(
    "PC, solo teclado: abrir, un gasto, un pago a un proveedor nuevo y anular",
    { tag: "@keyboard" },
    async ({ page, tenant }) => {
      const { person, url } = await shopWith(tenant, "owner");
      await enterCash(page, person, url);

      await tabTo(page, page.getByLabel("Monto inicial"));
      await page.keyboard.type("20000");
      await page.keyboard.press("Enter");
      await expect(opened(page)).toBeVisible();

      await tabTo(page, button(page, "Gasto"));
      await page.keyboard.press("Enter");
      await expect(page.getByLabel("Monto", { exact: true })).toBeFocused();
      await page.keyboard.type("1500");
      await page.keyboard.press("Tab");
      await page.keyboard.type("Artículos de limpieza");
      await page.keyboard.press("Enter");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(movements(page)).toContainText("Artículos de limpieza");
      await expect(button(page, "Gasto")).toBeFocused();

      await tabTo(page, button(page, "Pago a proveedor"));
      await page.keyboard.press("Enter");
      await expect(page.getByLabel("Monto", { exact: true })).toBeFocused();
      await page.keyboard.type("8000");
      await page.keyboard.press("Tab");
      await page.keyboard.type("Distribuidora Sur");
      await tabTo(page, button(page, "Agregar «Distribuidora Sur»"));
      await page.keyboard.press("Enter");
      await expect(button(page, "Cambiar")).toBeVisible();
      await tabTo(page, button(page, "Guardar"));
      await page.keyboard.press("Enter");
      await expect(movements(page)).toContainText("Distribuidora Sur");
      // 20.000 − 1.500 − 8.000
      await expect(page.getByRole("main")).toContainText(/\$\s10\.500,00/);

      await tabTo(page, button(page, /^Anular Gasto/));
      await page.keyboard.press("Enter");
      await expect(page.getByLabel("Motivo")).toBeFocused();
      await page.keyboard.type("Cargado dos veces");
      await page.keyboard.press("Enter");
      await expect(movements(page).locator("del")).toContainText("1.500,00");
      await expect(movements(page)).toContainText(
        "Lo anuló Ana Prueba: Cargado dos veces",
      );
      await expect(page.getByRole("main")).toContainText(/\$\s12\.000,00/);
    },
  );

  test("dos navegadores abren a la vez: una sola caja y el segundo ve quién la abrió", async ({
    browser,
    baseURL,
    tenant,
    admin,
  }) => {
    const { location, person, url } = await shopWith(tenant, "employee");
    const other = await tenant.addMember({
      role: "employee",
      locations: [location],
      fullName: "Beto Prueba",
    });
    const enter = async (who: TenantMember, amount: string) => {
      const context = await (browser as Browser).newContext({ baseURL });
      const page = await context.newPage();
      await enterCash(page, who, url);
      await page.getByLabel("Monto inicial").fill(amount);
      return page;
    };
    const pages = await Promise.all([
      enter(person, "20000"),
      enter(other, "15000"),
    ]);
    try {
      await Promise.all(
        pages.map((page) => button(page, "Abrir la caja").click()),
      );
      for (const page of pages) await expect(opened(page)).toBeVisible();

      const { data } = await admin
        .from("cash_sessions")
        .select("opening_float")
        .eq("location_id", location.id);
      expect(data).toHaveLength(1);

      const notice = /ya abrió la caja con .* no se guardó/;
      const seen = await Promise.all(
        pages.map((page) => page.getByText(notice).count()),
      );
      expect(seen.reduce((sum, count) => sum + count, 0)).toBe(1);
    } finally {
      await Promise.all(pages.map((page) => page.context().close()));
    }
  });

  test("conteo a ciegas: el efectivo no le llega al empleado en ninguna respuesta; al dueño sí", async ({
    page,
    browser,
    baseURL,
    tenant,
  }) => {
    const { location, person, url } = await shopWith(tenant, "employee");
    const owner = await tenant.addMember({
      role: "owner",
      locations: [location],
    });
    await enterCash(page, person, url);
    await openCash(page, "1111,11");

    // Dos ventas con montos que no aparecen por casualidad en ningún otro lado.
    const client = await apiAs(person);
    const sessionId = await openSessionId(client, location.id);
    for (const [kind, cents] of [
      ["cash", 2_345_678],
      ["qr_wallet", 321_045],
    ] as const) {
      const { error } = await sell(
        client,
        { locationId: location.id, sessionId },
        kind,
        cents,
      );
      expect(error).toBeNull();
    }

    /** El HTML, los datos de React (RSC) y la respuesta de cargar un gasto de 77,77. */
    const everythingSentTo = async (target: Page): Promise<string[]> => {
      const html = await (await target.goto(url))!.text();
      const rsc = await target.request.get(url, { headers: { RSC: "1" } });
      expect(rsc.headers()["content-type"]).toContain("text/x-component");
      await button(target, "Gasto").click();
      await target.getByLabel("Monto", { exact: true }).fill("77,77");
      await target.getByLabel("¿En qué se gastó?").fill("Pan");
      // Se lee al pasar: el navegador descarta el cuerpo de una acción ya consumida.
      let action = "";
      await target.route(`**${url}`, async (route) => {
        if (route.request().method() !== "POST") return route.fallback();
        const response = await route.fetch();
        action = await response.text();
        await route.fulfill({ response, body: action });
      });
      await button(target, "Guardar").click();
      await expect(target.getByRole("dialog")).toHaveCount(0);
      await target.unroute(`**${url}`);
      return [html, await rsc.text(), action];
    };
    const CASH_SOLD = 2_345_678;
    const TOTAL_SOLD = 2_666_723;
    const QR_SOLD = 321_045;
    const EXPECTED = 2_456_789;
    const EXPENSE = 7_777;

    const forEmployee = await everythingSentTo(page);
    for (const [i, body] of forEmployee.entries()) {
      // Control: es la respuesta de la caja, con lo que sí puede ver.
      expect(hasAmount(body, QR_SOLD), `respuesta ${i}`).toBe(true);
      for (const secret of [
        CASH_SOLD,
        TOTAL_SOLD,
        EXPECTED,
        EXPECTED - EXPENSE,
      ]) {
        expect(hasAmount(body, secret), `respuesta ${i}: ${secret}`).toBe(
          false,
        );
      }
      expect(body).not.toMatch(
        /breakdown|cashSales|expectedCash|totalSold|salesCount|sales_count/,
      );
    }
    await expect(page.getByRole("main")).toContainText(
      "Lo vendido en efectivo se ve al cerrar la caja",
    );

    // El mismo control con el dueño demuestra que se mira en el lugar correcto.
    const context = await browser.newContext({ baseURL });
    try {
      const ownerPage = await context.newPage();
      await enterCash(ownerPage, owner, url);
      const forOwner = await everythingSentTo(ownerPage);
      const expectedAtEach = [
        EXPECTED - EXPENSE,
        EXPECTED - EXPENSE,
        EXPECTED - 2 * EXPENSE,
      ];
      for (const [i, body] of forOwner.entries()) {
        for (const value of [CASH_SOLD, TOTAL_SOLD, expectedAtEach[i]!]) {
          expect(hasAmount(body, value), `dueño ${i}: ${value}`).toBe(true);
        }
      }
    } finally {
      await context.close();
    }
  });

  test("caja olvidada: avisa desde cuándo y quién, y deja cargar movimientos", async ({
    page,
    tenant,
    admin,
  }) => {
    const { location, person, url } = await shopWith(tenant, "employee");
    const register = await admin
      .from("cash_registers")
      .select("id")
      .eq("location_id", location.id)
      .single();
    const session = await admin.from("cash_sessions").insert({
      organization_id: tenant.organization.id,
      location_id: location.id,
      register_id: register.data?.id,
      opening_float: 5000,
      opened_by: person.id,
      opened_at: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString(),
    });
    expect(session.error).toBeNull();

    await enterCash(page, person, url);
    const notice = page
      .getByRole("alert")
      .filter({ hasText: "Esta caja está abierta desde" });
    await expect(notice).toContainText("Ana Prueba");
    await expect(notice).toContainText("Hay que contarla y cerrarla");
    await expect(
      notice.getByRole("link", { name: "Contar y cerrar la caja" }),
    ).toHaveAttribute("href", `${url}/cerrar`);

    await button(page, "Retiro").click();
    await page.getByLabel("Monto", { exact: true }).fill("100");
    await button(page, "Guardar").click();
    await expect(movements(page)).toContainText("Retiro");
  });

  test("se corta la red después de guardar: reintentar no duplica el gasto", async ({
    page,
    tenant,
    admin,
  }) => {
    const { location, person, url } = await shopWith(tenant, "employee");
    await enterCash(page, person, url);
    await openCash(page, "5000");

    let cut = false;
    await page.route(`**${url}`, async (route) => {
      if (route.request().method() !== "POST" || cut) return route.fallback();
      cut = true;
      await route.fetch(); // El servidor lo guarda…
      await route.abort("connectionreset"); // …y la respuesta no llega.
    });
    await button(page, "Gasto").click();
    await page.getByLabel("Monto", { exact: true }).fill("5000");
    await page.getByLabel("¿En qué se gastó?").fill("Pan");
    await button(page, "Guardar").click();

    await expect(
      page.getByText("No pudimos confirmar si se guardó."),
    ).toBeVisible();
    await expect(page.getByLabel("Monto", { exact: true })).toBeDisabled();
    const saved = () =>
      admin
        .from("cash_movements")
        .select("id, amount")
        .eq("location_id", location.id);
    expect((await saved()).data).toHaveLength(1);

    // Sin red, ni volver a la app ni querer cerrar la hoja pierden el reintento.
    const comeBack = () =>
      page.evaluate(() =>
        document.dispatchEvent(new Event("visibilitychange")),
      );
    await page.context().setOffline(true);
    await button(page, "Cerrar y ver los movimientos").click();
    await expect(page.getByRole("dialog")).toContainText("Sin conexión");
    await page.context().setOffline(false);

    await button(page, "Reintentar").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(movements(page).getByRole("listitem")).toHaveCount(1);
    expect((await saved()).data).toHaveLength(1);
    await expect(page.getByText("Sin conexión")).toHaveCount(0);

    // Volver a la app sin red deja la pantalla como estaba; con red, se pone al día sola.
    await page.context().setOffline(true);
    await comeBack();
    await expect(page.getByText("Sin conexión: los datos")).toBeVisible();
    await expect(movements(page)).toContainText("Pan");
    await page.context().setOffline(false);
    await expect(page.getByText("Sin conexión: los datos")).toHaveCount(0);
  });

  test("celular de 360 × 640 px: al guardar, la confirmación queda entera a la vista", async ({
    page,
    isMobile,
    tenant,
  }) => {
    test.skip(!isMobile, "es del celular");
    await page.setViewportSize({ width: 360, height: 640 });
    const { person, url } = await shopWith(tenant, "owner");
    await enterCash(page, person, url);
    await openCash(page, "20000");

    const save = async (type: string, amount: string) => {
      await button(page, type).click();
      await page.getByLabel("Monto", { exact: true }).fill(amount);
      await button(page, "Guardar").click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      const message = page
        .getByRole("main")
        .getByRole("status")
        .filter({ hasText: "guardado" });
      await expect(message).toHaveText(
        new RegExp(`^${type} de \\$\\s[\\d.]+,00 guardado$`),
      );
      await expect(button(page, type)).toBeFocused();

      // Entera entre el encabezado y la barra de abajo, sin tocar la pantalla.
      const box = (await message.boundingBox())!;
      const top = (await page.getByRole("banner").boundingBox())!;
      const bottom = (await bottomNav(page).boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(top.y + top.height);
      expect(box.y + box.height).toBeLessThanOrEqual(bottom.y);
    };
    for (const amount of ["100", "200", "300", "400"]) {
      await save("Retiro", amount);
    }
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await save("Aporte", "1500");
    await page.evaluate(() => window.scrollTo(0, 0));
    await save("Retiro", "1500");
  });

  for (const width of [375, 360]) {
    test(`celular de ${width} px: el flujo entra en el ancho y los botones miden 44 px`, async ({
      page,
      isMobile,
      tenant,
    }) => {
      test.skip(!isMobile, "es del celular");
      await page.setViewportSize({ width, height: 812 });
      const { person, url } = await shopWith(tenant, "owner");
      await enterCash(page, person, url);

      const fits = (scope: Locator) => fitsPhone(page, scope, width);
      const main = page.getByRole("main");
      await fits(main);
      await openCash(page, "1234567,89");
      await fits(bottomNav(page));

      await button(page, "Pago a proveedor").click();
      const sheet = page.getByRole("dialog");
      await page.getByLabel("Monto", { exact: true }).fill("987654,32");
      const name = "Distribuidora Mayorista de Golosinas y Bebidas del Oeste";
      await page.getByLabel("Proveedor", { exact: true }).fill(name);
      await fits(sheet);
      await button(page, `Agregar «${name}»`).click();
      await expect(button(page, "Cambiar")).toBeVisible();
      await fits(sheet);
      await button(page, "Guardar").click();
      await expect(sheet).toHaveCount(0);

      await expect(movements(page)).toContainText(name);
      await page.getByText("Ver la cuenta").click();
      await fits(main);

      await button(page, /^Anular Pago a proveedor/).click();
      await expect(page.getByRole("alertdialog")).toBeVisible();
      await fits(page.getByRole("alertdialog"));
      await page.getByLabel("Motivo").fill("Prueba");
      await button(page, "Anular").click();
      await expect(movements(page).locator("del")).toBeVisible();

      // La tarjeta recorta lo que se pasa, así que se mide el monto mismo.
      const expected = main
        .locator('[data-slot="card"]')
        .filter({ hasText: "Debería haber en el cajón" })
        .locator('[data-slot="card-title"]');
      const measure = () =>
        expected.evaluate((node) => ({
          size: parseFloat(getComputedStyle(node).fontSize),
          weight: getComputedStyle(node).fontWeight,
          spare: node.clientWidth - node.scrollWidth,
        }));
      const usual = await measure();
      expect(usual.size).toBeGreaterThanOrEqual(34);
      expect(usual.size).toBeLessThanOrEqual(36);
      expect(usual.weight).toBe("600");
      expect(usual.spare).toBeGreaterThanOrEqual(0);

      await button(page, "Retiro").click();
      await page.getByLabel("Monto", { exact: true }).fill("987654321,99");
      await button(page, "Guardar").click();
      await expect(expected).toContainText("986.419.754,10");
      const long = await measure();
      expect(long.spare).toBeGreaterThanOrEqual(0);
      expect(long.size).toBeGreaterThanOrEqual(24);
      await fits(main);
    });
  }
});
