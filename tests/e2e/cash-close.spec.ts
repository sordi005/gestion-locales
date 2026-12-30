import type { Page } from "@playwright/test";

import { signInThroughUi } from "./support/auth-ui";
import {
  apiAs,
  button,
  enterCash,
  fitsPhone,
  hasAmount,
  openCash,
  openSessionId,
  opened,
  sell,
  shopWith,
  tabTo,
  voidSale,
} from "./support/cash-ui";
import { expect, hydrated } from "./support/catalog-ui";
import { bottomNav } from "./support/shell-ui";
import { createTenant, test } from "./support/tenant-fixture";
import type { Tenant, TenantMember } from "./support/tenant-fixture";

// Contar y cerrar la caja contra la base real (C-23). Cada test usa su tenant.

const MISMATCH = "El conteo no coincide";
const heading = (page: Page) => page.getByRole("heading", { level: 1 });
const main = (page: Page) => page.getByRole("main");
const drawer = (page: Page) => page.getByLabel("Plata en el cajón");

/** Un local con la caja abierta por la API, y lo necesario para vender en ella. */
async function openShop(
  tenant: Tenant,
  role: "owner" | "employee",
  openingFloat: number,
) {
  const shop = await shopWith(tenant, role);
  const api = await apiAs(shop.person);
  const register = await api
    .from("cash_registers")
    .select("id")
    .eq("location_id", shop.location.id)
    .single();
  const { error } = await api.rpc("open_cash_session", {
    p_register_id: register.data?.id,
    p_opening_float: openingFloat,
  });
  expect(error).toBeNull();
  const sessionId = await openSessionId(api, shop.location.id);
  return {
    ...shop,
    api,
    sessionId,
    till: { locationId: shop.location.id, sessionId },
    closeUrl: `${shop.url}/cerrar`,
    summaryUrl: `${shop.url}/cierre/${sessionId}`,
  };
}

/** Ingresa directo a contar, y espera a que se pueda escribir. */
async function enterClose(page: Page, person: TenantMember, closeUrl: string) {
  await signInThroughUi(
    page,
    person,
    `/login?next=${encodeURIComponent(closeUrl)}`,
  );
  await expect(page).toHaveURL(closeUrl);
  await expect(drawer(page)).toBeEnabled();
}

async function countTotal(page: Page, amount: string) {
  await drawer(page).fill(amount);
  await button(page, "Seguir").click();
  await expect(
    page.getByRole("heading", { name: "Revisá y cerrá" }),
  ).toBeFocused();
}

test.describe("cerrar la caja", () => {
  test(
    "PC, solo teclado: el turno de ejemplo cierra con −$ 300 y una nota",
    { tag: "@keyboard" },
    async ({ page, tenant, admin }) => {
      const shop = await openShop(tenant, "employee", 20_000);
      for (const [kind, cents] of [
        ["cash", 750_000],
        ["qr_wallet", 400_000],
        ["debit_card", 220_000],
        ["bank_transfer", 600_000],
      ] as const) {
        expect((await sell(shop.api, shop.till, kind, cents)).error).toBeNull();
      }
      const mistake = await sell(shop.api, shop.till, "cash", 180_000);
      expect(mistake.error).toBeNull();
      await voidSale(mistake.id);
      const supplier = await shop.api
        .from("suppliers")
        .insert({ organization_id: tenant.organization.id, name: "Arcor" })
        .select("id")
        .single();
      expect(supplier.error).toBeNull();
      const { error } = await shop.api.from("cash_movements").insert(
        (
          [
            ["deposit", 2_000, null, null],
            ["expense", 1_500, "Limpieza", null],
            ["supplier_payment", 10_000, null, supplier.data?.id],
            ["withdrawal", 5_000, null, null],
          ] as const
        ).map(([type, amount, description, supplier_id]) => ({
          organization_id: tenant.organization.id,
          location_id: shop.location.id,
          cash_session_id: shop.sessionId,
          type,
          amount,
          description,
          supplier_id,
        })),
      );
      expect(error).toBeNull();

      await enterCash(page, shop.person, shop.url);
      await tabTo(page, page.getByRole("link", { name: "Cerrar la caja" }));
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(shop.closeUrl);
      await expect(drawer(page)).toBeEnabled();

      await tabTo(page, button(page, "Contar por billetes"));
      await page.keyboard.press("Enter");
      await tabTo(page, page.getByLabel("Billetes de $ 10.000"));
      await page.keyboard.type("1");
      await page.keyboard.press("Tab");
      await page.keyboard.type("1");
      await tabTo(page, page.getByLabel("Monedas y lo suelto"));
      await page.keyboard.type("700");
      await expect(main(page)).toContainText(/Total\$\s12\.700,00/);
      await page.keyboard.press("Enter");

      await tabTo(page, page.getByText("Comparar otros medios (opcional)"));
      await page.keyboard.press("Enter");
      await tabTo(page, page.getByLabel("Transferencia/Alias"));
      await page.keyboard.type("5000");
      await tabTo(page, button(page, "Cerrar la caja"));
      await page.keyboard.press("Enter");

      const notice = page.getByRole("alert").filter({ hasText: MISMATCH });
      await expect(notice).toBeFocused();
      await tabTo(page, page.getByLabel("¿Sabés qué pasó?"));
      await page.keyboard.type("Vuelto mal dado");
      await page.keyboard.press("Enter");

      await expect(page).toHaveURL(shop.summaryUrl);
      await expect(heading(page)).toHaveText(/^Faltan \$\s300,00$/);
      await expect(heading(page)).toBeFocused();
      for (const expected of [
        /Debería haber\$\s13\.000,00/,
        /Contado\$\s12\.700,00/,
        /Vuelto mal dado/,
        /Efectivo\$\s7\.500,00/,
        /Mercado Pago \(QR\)\$\s4\.000,00/,
        /Débito\$\s2\.200,00/,
        /Transferencia\/Alias\$\s6\.000,00/,
        /dice \$\s5\.000,00 · Diferencia -\$\s1\.000,00/,
        /4 ventas por \$\s19\.700,00/,
        /1 anulada por \$\s1\.800,00/,
      ]) {
        await expect(main(page)).toContainText(expected);
      }

      const { data } = await admin
        .from("cash_sessions")
        .select(
          "status, counted_cash, count_detail, cash_difference, difference_note",
        )
        .eq("id", shop.sessionId)
        .single();
      expect(data).toMatchObject({
        status: "closed",
        counted_cash: 12_700,
        cash_difference: -300,
        count_detail: {
          denominations: [
            { value: 10_000, quantity: 1 },
            { value: 2_000, quantity: 1 },
          ],
          loose: 700,
        },
      });

      // "Atrás" no vuelve al conteo.
      await page.goBack();
      await expect(page).toHaveURL(shop.url);
    },
  );

  test("sin diferencia: cierra justa, sin pedir nota, y al abrir pregunta si hay lo mismo", async ({
    page,
    tenant,
  }) => {
    const { person, url } = await shopWith(tenant, "employee");
    await enterCash(page, person, url);
    await openCash(page, "5000");
    await page.getByRole("link", { name: "Cerrar la caja" }).click();
    await expect(drawer(page)).toBeEnabled();
    await countTotal(page, "5000");
    await button(page, "Cerrar la caja").click();

    await expect(heading(page)).toHaveText("La caja cerró justa");
    await expect(main(page)).not.toContainText("Nota:");

    await page
      .getByRole("main")
      .getByRole("link", { name: "Ir a la caja" })
      .click();
    await expect(
      page.getByRole("link", { name: "Ver el resumen del último cierre" }),
    ).toBeVisible();
    await expect(main(page)).toContainText("¿Hay lo mismo?");
    await expect(page.getByLabel("Monto inicial")).toHaveCount(0);
    await (await hydrated(button(page, /^Sí, hay \$\s5\.000,00$/))).click();
    await expect(opened(page)).toBeVisible();
  });

  test("a ciegas: ni el dueño ni el empleado reciben el esperado antes de cerrar", async ({
    page,
    browser,
    baseURL,
    tenant,
  }) => {
    const shop = await openShop(tenant, "employee", 1_111.11);
    const owner = await tenant.addMember({
      role: "owner",
      locations: [shop.location],
    });
    const CASH_SOLD = 2_345_678;
    const QR_SOLD = 321_045;
    const EXPECTED = 2_456_789;
    const COUNTED = 2_400_044;
    const DIFFERENCE = 56_745;
    const secrets = [
      CASH_SOLD,
      QR_SOLD,
      CASH_SOLD + QR_SOLD,
      EXPECTED,
      DIFFERENCE,
    ];
    for (const [kind, cents] of [
      ["cash", CASH_SOLD],
      ["qr_wallet", QR_SOLD],
    ] as const) {
      expect((await sell(shop.api, shop.till, kind, cents)).error).toBeNull();
    }

    /** La página, los datos de React y la respuesta de cada intento de cerrar. */
    const look = async (target: Page) => {
      const html = await (await target.goto(shop.closeUrl))!.text();
      const rsc = await target.request.get(shop.closeUrl, {
        headers: { RSC: "1" },
      });
      expect(rsc.headers()["content-type"]).toContain("text/x-component");
      const bodies = [html, await rsc.text()];
      for (const body of bodies) expect(body).toContain("Mercado Pago (QR)");
      return bodies;
    };
    const answers: string[] = [];
    const listen = (target: Page) =>
      target.route(`**${shop.closeUrl}`, async (route) => {
        if (route.request().method() !== "POST") return route.fallback();
        const response = await route.fetch();
        const body = await response.text();
        answers.push(body);
        await route.fulfill({ response, body });
      });
    const expectBlind = (bodies: readonly string[]) => {
      for (const [i, body] of bodies.entries()) {
        for (const secret of secrets) {
          expect(hasAmount(body, secret), `respuesta ${i}: ${secret}`).toBe(
            false,
          );
        }
        expect(body).not.toMatch(
          /breakdown|cashSales|expectedCash|expected_cash|totalSold|difference/i,
        );
      }
    };

    const context = await browser.newContext({ baseURL });
    try {
      const ownerPage = await context.newPage();
      await enterClose(ownerPage, owner, shop.closeUrl);
      expectBlind(await look(ownerPage));
      await listen(ownerPage);

      // Falta o sobra: la misma respuesta y el mismo texto.
      const texts: (string | null)[] = [];
      for (const amount of ["24000,44", "25000,44"]) {
        await expect(drawer(ownerPage)).toBeEnabled();
        await countTotal(ownerPage, amount);
        await button(ownerPage, "Cerrar la caja").click();
        const notice = ownerPage
          .getByRole("alert")
          .filter({ hasText: MISMATCH });
        await expect(notice).toBeVisible();
        texts.push(await notice.textContent());
        await button(ownerPage, "Contar de nuevo").click();
      }
      expect(texts[0]).toBe(texts[1]);
      expect(answers).toHaveLength(2);
      const errors = answers.map((body) => /\{"ok":false.*/.exec(body)?.[0]);
      expect(errors[0]).toContain("CJ-E05");
      expect(errors[0]).toBe(errors[1]);
      expectBlind(answers);
    } finally {
      await context.close();
    }

    await enterClose(page, shop.person, shop.closeUrl);
    expectBlind(await look(page));
    answers.length = 0;
    await listen(page);
    await expect(drawer(page)).toBeEnabled();
    await countTotal(page, (COUNTED / 100).toFixed(2).replace(".", ","));
    await button(page, "Cerrar la caja").click();
    await page.getByLabel("¿Sabés qué pasó?").fill("Prueba");
    await button(page, "Cerrar con la nota").click();
    await expect(page).toHaveURL(shop.summaryUrl);
    expect(answers).toHaveLength(2);
    expectBlind(answers);

    // Control: el resumen sí los trae, así que se buscó bien.
    const summary = await (await page.goto(shop.summaryUrl))!.text();
    for (const secret of secrets) {
      if (secret === CASH_SOLD + QR_SOLD) continue;
      expect(hasAmount(summary, secret), `resumen: ${secret}`).toBe(true);
    }
  });

  test("dos cierran a la vez: gana uno, el otro se entera, y no entra ninguna venta más", async ({
    page,
    browser,
    baseURL,
    tenant,
    admin,
  }) => {
    const shop = await openShop(tenant, "employee", 5_000);
    const other = await tenant.addMember({
      role: "employee",
      locations: [shop.location],
      fullName: "Beto Prueba",
    });
    const context = await browser.newContext({ baseURL });
    try {
      const otherPage = await context.newPage();
      await enterClose(page, shop.person, shop.closeUrl);
      await enterClose(otherPage, other, shop.closeUrl);
      await countTotal(page, "5000");
      await countTotal(otherPage, "5000");
      const pages = [page, otherPage];
      await Promise.all(
        pages.map((target) => button(target, "Cerrar la caja").click()),
      );

      const lost = /ya cerró esta caja\. Tu conteo no se guardó/;
      for (const target of pages) {
        await expect(
          target
            .getByText(lost)
            .or(target.getByRole("heading", { name: "La caja cerró justa" })),
        ).toBeVisible();
      }
      const told = await Promise.all(
        pages.map((target) => target.getByText(lost).count()),
      );
      expect(told.reduce((sum, count) => sum + count, 0)).toBe(1);
    } finally {
      await context.close();
    }

    const frozen = () =>
      admin
        .from("cash_sessions")
        .select("counted_cash, cash_difference, closing_snapshot, closed_by")
        .eq("id", shop.sessionId)
        .single();
    const before = (await frozen()).data;
    const late = await sell(shop.api, shop.till, "cash", 100_000);
    expect(late.error?.message).toContain("VT-E06");
    expect((await frozen()).data).toEqual(before);
  });

  for (const recover of ["Reintentar", "recargar"] as const) {
    test(`se corta la red después de cerrar: ${recover} termina en el mismo resumen`, async ({
      page,
      tenant,
    }) => {
      const shop = await openShop(tenant, "employee", 5_000);
      await enterClose(page, shop.person, shop.closeUrl);
      let cut = false;
      await page.route(`**${shop.closeUrl}`, async (route) => {
        if (route.request().method() !== "POST" || cut) return route.fallback();
        cut = true;
        await route.fetch(); // El servidor la cierra…
        await route.abort("connectionreset"); // …y la respuesta no llega.
      });
      await countTotal(page, "5000");
      await button(page, "Cerrar la caja").click();
      await expect(
        page.getByText("No pudimos confirmar si se guardó."),
      ).toBeVisible();
      await expect(button(page, "Contar de nuevo")).toHaveCount(0);

      if (recover === "Reintentar") {
        await button(page, "Reintentar").click();
      } else {
        await page.reload();
        await expect(main(page)).toContainText("No hay una caja abierta");
        await page.getByRole("link", { name: "Ver el resumen" }).click();
      }
      await expect(page).toHaveURL(shop.summaryUrl);
      await expect(heading(page)).toHaveText("La caja cerró justa");
    });
  }

  test("el conteo sigue ahí al recargar, y no pasa a otra persona", async ({
    page,
    tenant,
  }) => {
    const shop = await openShop(tenant, "employee", 5_000);
    await enterClose(page, shop.person, shop.closeUrl);
    await button(page, "Contar por billetes").click();
    await page.getByLabel("Billetes de $ 1.000").fill("5");
    await page.reload();
    await expect(page.getByLabel("Billetes de $ 1.000")).toHaveValue("5");

    // Otra persona en la misma pestaña, sin haber tocado "Cerrar sesión".
    const other = await tenant.addMember({
      role: "employee",
      locations: [shop.location],
    });
    await page.context().clearCookies();
    await enterClose(page, other, shop.closeUrl);
    await expect(drawer(page)).toHaveValue("");
  });

  test("el resumen lo ven quien cerró y quien controla; para los demás no existe", async ({
    browser,
    baseURL,
    tenant,
    admin,
  }) => {
    const shop = await openShop(tenant, "employee", 5_000);
    const closed = await shop.api.rpc("close_cash_session", {
      p_session_id: shop.sessionId,
      p_counted_cash: 5_000,
    });
    expect(closed.error).toBeNull();
    const member = (role: "owner" | "manager" | "employee") =>
      tenant.addMember({ role, locations: [shop.location] });
    const elsewhere = await createTenant(admin);
    const outsider = await shopWith(elsewhere.tenant, "owner");

    for (const [who, sees] of [
      [shop.person, true],
      [await member("manager"), true],
      [await member("owner"), true],
      [await member("employee"), false],
      [outsider.person, false],
    ] as const) {
      const context = await browser.newContext({ baseURL });
      try {
        const page = await context.newPage();
        await signInThroughUi(page, who);
        await expect(page).toHaveURL(/\/l\//);
        const response = await page.goto(shop.summaryUrl);
        if (sees) {
          await expect(heading(page)).toHaveText("La caja cerró justa");
        } else {
          expect(response?.status()).toBe(404);
          await expect(page.getByText("La caja cerró justa")).toHaveCount(0);
        }
        if (who === outsider.person) continue;
        await page.goto(shop.url);
        await expect(button(page, /^Sí, hay/)).toBeVisible();
        await expect(
          page.getByRole("link", { name: "Ver el resumen del último cierre" }),
        ).toHaveCount(sees ? 1 : 0);
      } finally {
        await context.close();
      }
    }
    await elsewhere.dispose();
  });

  test("el dueño cierra: su respuesta tampoco trae los números, se guarda exacto al centavo y anular después no cambia el resumen", async ({
    page,
    tenant,
    admin,
  }) => {
    const shop = await openShop(tenant, "owner", 1_111.11);
    const sale = await sell(shop.api, shop.till, "cash", 2_345_678);
    expect(sale.error).toBeNull();
    await enterClose(page, shop.person, shop.closeUrl);
    let answer = "";
    await page.route(`**${shop.closeUrl}`, async (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      const response = await route.fetch();
      answer = await response.text();
      await route.fulfill({ response, body: answer });
    });
    await button(page, "Contar por billetes").click();
    await page.getByLabel("Monedas y lo suelto").fill("999999999999,99");
    await button(page, "Seguir").click();
    await button(page, "Cerrar la caja").click();
    await page.getByLabel("¿Sabés qué pasó?").fill("Prueba");
    await button(page, "Cerrar con la nota").click();
    await expect(page).toHaveURL(shop.summaryUrl);
    expect(answer).toContain('"status":"closed"');
    // Esperado: 1.111,11 + 23.456,78. Diferencia: lo contado menos eso.
    for (const secret of [2_345_678, 2_456_789, 99_999_997_543_210]) {
      expect(hasAmount(answer, secret), String(secret)).toBe(false);
    }

    const exact = await admin
      .from("cash_sessions")
      .select("counted_cash::text, count_detail->>loose")
      .eq("id", shop.sessionId)
      .single();
    expect(exact.data).toEqual({
      counted_cash: "999999999999.99",
      loose: "999999999999.99",
    });

    await expect(heading(page)).toHaveText(/^Sobran/);
    const before = await main(page).innerText();
    await voidSale(sale.id);
    await page.reload();
    await expect(heading(page)).toHaveText(/^Sobran/);
    expect(await main(page).innerText()).toBe(before);
  });

  test("comercio suspendido: no hay nada para contar ni cerrar", async ({
    page,
    tenant,
  }) => {
    const shop = await openShop(tenant, "owner", 5_000);
    await tenant.setOrganizationStatus("suspended");
    await signInThroughUi(
      page,
      shop.person,
      `/login?next=${encodeURIComponent(shop.closeUrl)}`,
    );
    await expect(page).toHaveURL(shop.closeUrl);
    await expect(main(page)).toContainText("no se puede cerrar la caja");
    await expect(main(page).getByRole("textbox")).toHaveCount(0);
    await page.goto(shop.url);
    await expect(opened(page)).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Cerrar la caja" }),
    ).toHaveCount(0);
  });

  test("una caja olvidada se cierra y deja abrir otra", async ({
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
    await page.getByRole("link", { name: "Contar y cerrar la caja" }).click();
    await expect(drawer(page)).toBeEnabled();
    await countTotal(page, "5000");
    await button(page, "Cerrar la caja").click();
    await expect(heading(page)).toHaveText("La caja cerró justa");

    await page.goto(url);
    await (await hydrated(button(page, "No, hay otra cantidad"))).click();
    await expect(page.getByLabel("Monto inicial")).toBeFocused();
    await page.getByLabel("Monto inicial").fill("4000");
    await expect(main(page)).toContainText("menos que en el último cierre");
    await button(page, "Abrir la caja").click();
    await expect(opened(page)).toBeVisible();
  });

  test("celular de 375 × 812 px: todo entra, y al imprimir sale solo el resumen", async ({
    page,
    isMobile,
    tenant,
  }) => {
    test.skip(!isMobile, "es del celular");
    const width = 375;
    await page.setViewportSize({ width, height: 812 });
    const shop = await openShop(tenant, "employee", 5_000);
    const { error } = await shop.api.from("cash_movements").insert({
      organization_id: tenant.organization.id,
      location_id: shop.location.id,
      cash_session_id: shop.sessionId,
      type: "withdrawal",
      amount: 1_000,
    });
    expect(error).toBeNull();
    await enterClose(page, shop.person, shop.closeUrl);

    /** El botón principal se puede llevar a la vista sin que lo tape la barra. */
    const reachable = async (name: string) => {
      await button(page, name).scrollIntoViewIfNeeded();
      const box = (await button(page, name).boundingBox())!;
      const bar = (await bottomNav(page).boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual(bar.y);
    };
    const numeric = async (label: string, mode: string) => {
      const field = page.getByLabel(label);
      await expect(field).toHaveAttribute("inputmode", mode);
      const size = await field.evaluate((el) =>
        Number.parseFloat(getComputedStyle(el).fontSize),
      );
      expect(size).toBeGreaterThanOrEqual(16);
    };

    await fitsPhone(page, main(page), width);
    await numeric("Plata en el cajón", "decimal");
    await button(page, "Contar por billetes").click();
    await numeric("Billetes de $ 1.000", "numeric");
    await page.getByLabel("Billetes de $ 1.000").fill("5");
    await fitsPhone(page, main(page), width);
    await reachable("Seguir");
    await button(page, "Seguir").click();

    await page.getByText("Comparar otros medios (opcional)").click();
    await page.getByLabel("Débito").fill("0");
    await fitsPhone(page, main(page), width);
    await reachable("Cerrar la caja");
    await button(page, "Cerrar la caja").click();
    await expect(
      page.getByRole("alert").filter({ hasText: MISMATCH }),
    ).toBeFocused();
    await page.getByLabel("¿Sabés qué pasó?").fill("Sobraba de ayer");
    await fitsPhone(page, main(page), width);
    await button(page, "Cerrar con la nota").click();

    await expect(heading(page)).toHaveText(/^Sobran \$\s1\.000,00$/);
    await fitsPhone(page, main(page), width);

    // En el papel y en una pantalla ancha, que es donde está el menú lateral.
    for (const size of [
      { width, height: 812 },
      { width: 1366, height: 768 },
    ]) {
      await page.setViewportSize(size);
      await page.emulateMedia({ media: "print" });
      await expect(heading(page)).toBeVisible();
      await expect(
        page.getByText("Retiros", { exact: true }).filter({ visible: true }),
      ).toHaveCount(1);
      await expect(page.getByText(/Local Centro · Cierre del/)).toBeVisible();
      await expect(
        page.getByRole("list", { name: "Movimientos" }),
      ).toBeVisible();
      await expect(page.getByRole("navigation")).toHaveCount(0);
      await expect(page.getByRole("banner")).toHaveCount(0);
      await expect(page.getByRole("complementary")).toHaveCount(0);
      await expect(main(page).getByRole("button")).toHaveCount(0);
      await page.emulateMedia({ media: "screen" });
    }

    // Cambio de turno.
    await main(page).getByRole("button", { name: "Cerrar sesión" }).click();
    await expect(page).toHaveURL(/\/login/);
  });
});
