import type { Browser, Locator, Page } from "@playwright/test";

import { newSaleId } from "@/shared/lib/ids";

import { signInThroughUi } from "./support/auth-ui";
import { expect } from "./support/catalog-ui";
import { bottomNav } from "./support/shell-ui";
import { createPublishableClient } from "./support/supabase-admin";
import { test } from "./support/tenant-fixture";
import type {
  Role,
  Tenant,
  TenantLocation,
  TenantMember,
} from "./support/tenant-fixture";

// La pantalla de caja contra la base real (C-22). Cada test usa su tenant descartable.

type Shop = { location: TenantLocation; person: TenantMember; url: string };

async function shopWith(tenant: Tenant, role: Role): Promise<Shop> {
  const location = await tenant.addLocation("Local Centro");
  const person = await tenant.addMember({
    role,
    locations: [location],
    fullName: "Ana Prueba",
  });
  return { location, person, url: `/l/${location.id}/caja` };
}

/** Ingresa por la pantalla, directo a la caja. */
async function enterCash(page: Page, person: TenantMember, url: string) {
  await signInThroughUi(page, person, `/login?next=${encodeURIComponent(url)}`);
  await expect(page).toHaveURL(url);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Caja");
}

const button = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: typeof name === "string" });
const movements = (page: Page) =>
  page.getByRole("list", { name: "Movimientos" });
const opened = (page: Page) =>
  page.getByRole("heading", { name: "Caja abierta" });

async function openCash(page: Page, amount: string) {
  await page.getByLabel("Monto inicial").fill(amount);
  await button(page, "Abrir la caja").click();
  await expect(opened(page)).toBeVisible();
}

/** La Data API con los permisos de la persona. */
async function apiAs(person: TenantMember) {
  const client = createPublishableClient();
  const { error } = await client.auth.signInWithPassword({
    email: person.email,
    password: person.password,
  });
  expect(error).toBeNull();
  return client;
}

/** Tab hasta que el elemento reciba el foco. */
async function tabTo(page: Page, target: Locator) {
  await expect(target).toBeVisible();
  for (let i = 0; i < 40; i += 1) {
    if (await target.evaluate((el) => el === document.activeElement)) return;
    await page.keyboard.press("Tab");
  }
  await expect(target).toBeFocused();
}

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
    const session = await client.from("cash_sessions").select("id").single();
    const methods = await client.from("payment_methods").select("id, kind");
    expect(session.error).toBeNull();
    const methodId = (kind: string) =>
      (methods.data ?? []).find((method) => method.kind === kind)?.id;
    for (const [kind, cents] of [
      ["cash", 2_345_678],
      ["qr_wallet", 321_045],
    ] as const) {
      const { error } = await client.rpc("register_sale", {
        p_location_id: location.id,
        p_payload: {
          version: 1,
          id: newSaleId(),
          cash_session_id: session.data?.id,
          sold_at: new Date().toISOString(),
          total_cents: cents,
          items: [
            {
              line_no: 1,
              item_type: "manual",
              description: "Varios",
              quantity_milli: 1_000,
              unit_price_cents: cents,
            },
          ],
          payments: [
            {
              payment_method_id: methodId(kind),
              method_kind: kind,
              amount_cents: cents,
              ...(kind === "cash" && { cash_received_cents: cents }),
            },
          ],
        },
      });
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
    const shapes = (cents: number) => {
      const plain = (cents / 100).toFixed(2);
      const [whole = "", decimals = ""] = plain.split(".");
      const local = `${whole.replace(/\B(?=(\d{3})+$)/g, ".")},${decimals}`;
      return [String(cents), plain, local];
    };
    const has = (body: string, cents: number) =>
      shapes(cents).some((shape) => body.includes(shape));

    const CASH_SOLD = 2_345_678;
    const TOTAL_SOLD = 2_666_723;
    const QR_SOLD = 321_045;
    const EXPECTED = 2_456_789;
    const EXPENSE = 7_777;

    const forEmployee = await everythingSentTo(page);
    for (const [i, body] of forEmployee.entries()) {
      // Control: es la respuesta de la caja, con lo que sí puede ver.
      expect(has(body, QR_SOLD), `respuesta ${i}`).toBe(true);
      for (const secret of [
        CASH_SOLD,
        TOTAL_SOLD,
        EXPECTED,
        EXPECTED - EXPENSE,
      ]) {
        expect(has(body, secret), `respuesta ${i}: ${secret}`).toBe(false);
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
          expect(has(body, value), `dueño ${i}: ${value}`).toBe(true);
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
    await expect(button(page, /cerrar la caja/i)).toHaveCount(0);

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

      const fits = async (scope: Locator) => {
        // Las hojas y los diálogos entran con una animación: se mide al terminar.
        await scope.evaluate((el) =>
          Promise.all(
            el.getAnimations().map((animation) => animation.finished),
          ),
        );
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
        ).toBeLessThanOrEqual(width);
        const targets = scope.locator("button, a, input, summary");
        for (const target of await targets.all()) {
          if (!(await target.isVisible())) continue;
          const box = await target.boundingBox();
          const label = await target.evaluate((el) => el.outerHTML);
          expect(box?.height, label.slice(0, 200)).toBeGreaterThanOrEqual(44);
          expect(box!.x + box!.width).toBeLessThanOrEqual(width);
        }
      };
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
    });
  }
});
