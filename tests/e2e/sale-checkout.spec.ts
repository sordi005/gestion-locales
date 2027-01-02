import type { Locator, Page, Request } from "@playwright/test";
import type { SupabaseClient } from "@supabase/supabase-js";

import { expect } from "./support/catalog-ui";
import {
  CODES,
  addByCode,
  button,
  closeCash,
  codeField,
  enterSale,
  openCashFor,
  saleLine,
  saleLines,
  saleShop,
  savedSaleId,
  seedSaleProducts,
} from "./support/sale-ui";
import type { SaleShop } from "./support/sale-ui";
import { test } from "./support/tenant-fixture";
import type { Tenant } from "./support/tenant-fixture";
import { readerBurst } from "./support/usb-reader";

// El cobro contra la base real (C-20). Lo que importa se mira en la base: qué pagos
// quedaron y que haya una sola venta. La cámara está en `sale-camera.spec.ts`.

test.describe.configure({ timeout: 90_000 });

const MERCADO_PAGO = "Mercado Pago (QR)";
const TRANSFER = "Transferencia/Alias";
const UNKNOWN = "No sabemos si la venta se registró";

const panel = (page: Page) => page.getByRole("region", { name: "Cobro" });
const received = (page: Page) => page.getByLabel(/^Entregó/);
const registeredSale = (page: Page) =>
  page.getByText(/^Venta N\.º \d+ registrada$/);
const isRegister = (request: Request) =>
  request.method() === "POST" &&
  (request.postData() ?? "").includes("cash_session_id");

type SavedPayment = {
  method_kind: string;
  amount: number;
  cash_received: number | null;
};
type SavedSale = {
  id: string;
  total: number;
  cash_session_id: string;
  payments: SavedPayment[];
};

/** Las ventas del local como quedaron en la base, con sus pagos por tipo. */
async function salesOf(
  admin: SupabaseClient,
  { location }: SaleShop,
): Promise<SavedSale[]> {
  const sales = await admin
    .from("sales")
    .select("id, total, cash_session_id")
    .eq("location_id", location.id)
    .order("sale_number");
  expect(sales.error).toBeNull();
  const payments = await admin
    .from("payments")
    .select("sale_id, method_kind, amount, cash_received")
    .eq("location_id", location.id)
    .order("method_kind");
  expect(payments.error).toBeNull();
  return (sales.data ?? []).map((sale) => ({
    ...sale,
    payments: (payments.data ?? [])
      .filter((payment) => payment.sale_id === sale.id)
      .map(({ method_kind, amount, cash_received }) => ({
        method_kind,
        amount,
        cash_received,
      })),
  }));
}

/** Entra a Vender con una venta de $ 2.500 cargada (alfajor y agua). */
async function shopWithCart(
  page: Page,
  admin: SupabaseClient,
  tenant: Tenant,
): Promise<SaleShop> {
  const shop = await saleShop(admin, tenant);
  await seedSaleProducts(admin, tenant.organization.id);
  await enterSale(page, shop.person, shop.url);
  await addByCode(page, CODES.alfajor, "Alfajor triple");
  await addByCode(page, CODES.agua, "Agua mineral");
  return shop;
}

/** Toca "Cobrar" y espera a que "Confirmar" acepte toques. */
async function openCheckout(page: Page): Promise<void> {
  await button(page, "Cobrar").click();
  await expect(button(page, "Confirmar")).toHaveAttribute(
    "aria-disabled",
    "false",
  );
}

test(
  "PC, solo teclado: efectivo justo, con vuelto y Mercado Pago con efectivo",
  { tag: "@keyboard" },
  async ({ page, tenant, admin }) => {
    const shop = await saleShop(admin, tenant);
    await seedSaleProducts(admin, tenant.organization.id);
    await enterSale(page, shop.person, shop.url);
    await expect(codeField(page)).toBeFocused();

    await readerBurst(page, CODES.alfajor);
    await expect(saleLines(page)).toHaveCount(1);
    await page.keyboard.press("F9");
    await expect(panel(page)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(registeredSale(page)).toBeVisible();
    await expect(codeField(page)).toBeFocused();

    // La lectura siguiente cierra el resumen y ya es de la venta nueva.
    await readerBurst(page, CODES.alfajor);
    await expect(saleLines(page)).toHaveCount(1);
    await expect(registeredSale(page)).toHaveCount(0);
    await page.keyboard.press("F9");
    await expect(panel(page)).toBeFocused();
    await page.keyboard.press("1");
    await expect(received(page)).toBeFocused();
    await page.keyboard.type("2000", { delay: 50 });
    await expect(panel(page)).toContainText("500,00");
    await page.keyboard.press("Enter");
    await expect(panel(page)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(registeredSale(page)).toBeVisible();
    await expect(
      page.getByRole("status").filter({ has: registeredSale(page) }),
    ).toContainText("500,00");

    await readerBurst(page, CODES.yerba);
    await expect(saleLines(page)).toHaveCount(1);
    await page.keyboard.press("F9");
    await expect(panel(page)).toBeFocused();
    await page.keyboard.press("3");
    const amount = page.getByLabel(MERCADO_PAGO, { exact: true });
    await expect(amount).toBeFocused();
    await page.keyboard.type("4000", { delay: 50 });
    await page.keyboard.press("Enter");
    await expect(amount).toHaveValue("4.000,00");
    await expect(panel(page)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(registeredSale(page)).toBeVisible();

    const sales = await salesOf(admin, shop);
    expect(sales.map((sale) => sale.payments)).toEqual([
      [{ method_kind: "cash", amount: 1500, cash_received: 1500 }],
      [{ method_kind: "cash", amount: 1500, cash_received: 2000 }],
      [
        { method_kind: "cash", amount: 1200, cash_received: 1200 },
        { method_kind: "qr_wallet", amount: 4000, cash_received: null },
      ],
    ]);
  },
);

test(
  "PC: el lector en pleno cobro no confirma ni cambia nada",
  { tag: "@keyboard" },
  async ({ page, tenant, admin }) => {
    const shop = await shopWithCart(page, admin, tenant);
    await page.keyboard.press("F9");
    await expect(panel(page)).toBeFocused();
    await readerBurst(page, CODES.yerba);
    await expect(page.getByText(/volvé al carrito/)).toBeVisible();
    await expect(
      page.getByRole("list", { name: "Pagos cargados" }),
    ).toHaveCount(0);
    await expect(saleLines(page)).toHaveCount(2);
    expect(await salesOf(admin, shop)).toEqual([]);
  },
);

test("un medio de más no se acepta, y uno que exige referencia la pide", async ({
  page,
  tenant,
  admin,
}) => {
  const required = await admin
    .from("payment_methods")
    .update({ requires_reference: true })
    .eq("organization_id", tenant.organization.id)
    .eq("kind", "bank_transfer");
  expect(required.error).toBeNull();
  const shop = await shopWithCart(page, admin, tenant);
  await openCheckout(page);

  await button(page, TRANSFER).click();
  const amount = page.getByLabel(TRANSFER, { exact: true });
  await amount.fill("3000");
  await expect(panel(page)).toContainText("supera lo que falta cobrar");
  await expect(button(page, "Confirmar")).toBeDisabled();
  await amount.fill("2500");
  await button(page, "Confirmar").click();

  const reference = page.getByLabel("Referencia (obligatoria)");
  await expect(reference).toBeFocused();
  await expect(panel(page)).toContainText("Falta la referencia del pago.");
  expect(await salesOf(admin, shop)).toEqual([]);

  await reference.fill("Operación 4567");
  await button(page, "Confirmar").click();
  await expect(registeredSale(page)).toBeVisible();
  expect(await salesOf(admin, shop)).toMatchObject([
    { total: 2500, payments: [{ method_kind: "bank_transfer" }] },
  ]);
});

test("un medio desactivado durante el cobro se señala y se elige otro sin perder la venta", async ({
  page,
  tenant,
  admin,
}) => {
  const shop = await shopWithCart(page, admin, tenant);
  const id = await savedSaleId(page, shop.person, 2);
  await openCheckout(page);
  await button(page, "Crédito").click();
  const disabled = await admin
    .from("payment_methods")
    .update({ is_active: false })
    .eq("organization_id", tenant.organization.id)
    .eq("kind", "credit_card");
  expect(disabled.error).toBeNull();

  await button(page, "Confirmar").click();
  await expect(panel(page)).toContainText("Este medio ya no está disponible");
  await expect(button(page, "Crédito")).toHaveCount(0);
  await button(page, "Quitar Crédito").click();
  await button(page, "Débito").click();
  await button(page, "Confirmar").click();
  await expect(registeredSale(page)).toBeVisible();
  expect(await salesOf(admin, shop)).toMatchObject([
    { id, payments: [{ method_kind: "debit_card" }] },
  ]);
});

test("paga una parte en efectivo: el botón lleva al monto y el resto pasa a efectivo", async ({
  page,
  tenant,
  admin,
}) => {
  const shop = await shopWithCart(page, admin, tenant);
  await openCheckout(page);
  await button(page, MERCADO_PAGO).click();
  await button(page, "Paga una parte en efectivo").click();
  const amount = page.getByLabel(MERCADO_PAGO, { exact: true });
  await expect(amount).toBeFocused();
  await expect(panel(page)).toContainText("El resto va en efectivo");
  await page.keyboard.type("1800", { delay: 50 });
  await expect(panel(page)).toContainText("700,00");

  // Con lugar para otro, se suma; y el efectivo sigue siendo el resto.
  await button(page, "Débito").click();
  await page.getByLabel("Débito", { exact: true }).fill("200");
  await button(page, "Confirmar").click();
  await expect(registeredSale(page)).toBeVisible();
  expect(await salesOf(admin, shop)).toMatchObject([
    {
      total: 2500,
      payments: [
        { method_kind: "cash", amount: 500 },
        { method_kind: "debit_card", amount: 200 },
        { method_kind: "qr_wallet", amount: 1800 },
      ],
    },
  ]);
});

test.describe("el atrás del celular y del navegador", () => {
  test("retrocede de a un paso y no sale de Vender", async ({
    page,
    tenant,
    admin,
  }) => {
    const shop = await shopWithCart(page, admin, tenant);
    const id = await savedSaleId(page, shop.person, 2);
    await openCheckout(page);
    await button(page, MERCADO_PAGO).click();
    await expect(page.getByLabel(MERCADO_PAGO, { exact: true })).toBeVisible();

    await page.goBack();
    await expect(page.getByLabel(MERCADO_PAGO, { exact: true })).toHaveCount(0);
    await expect(received(page)).toBeVisible();

    await page.goBack();
    await expect(panel(page)).toHaveCount(0);
    await expect(page).toHaveURL(shop.url);
    await expect(saleLines(page)).toHaveCount(2);
    expect(await savedSaleId(page, shop.person, 2)).toBe(id);

    // Después de volver, el cobro anda igual que la primera vez.
    await openCheckout(page);
    await button(page, "Confirmar").click();
    await expect(registeredSale(page)).toBeVisible();
    expect(await salesOf(admin, shop)).toMatchObject([
      { id, payments: [{ method_kind: "cash", amount: 2500 }] },
    ]);
  });

  test("sin respuesta no sale ni pierde la venta, y después de cobrar no vuelve al cobro", async ({
    page,
    tenant,
    admin,
  }) => {
    const shop = await shopWithCart(page, admin, tenant);
    let lost = 0;
    await page.route(shop.url, async (route) => {
      if (!isRegister(route.request()) || lost > 0) return route.fallback();
      lost += 1;
      await route.fetch();
      await route.abort("connectionreset");
    });
    await openCheckout(page);
    await button(page, "Débito").click();
    await button(page, "Confirmar").click();
    await expect(page.getByText(UNKNOWN)).toBeVisible();
    for (let press = 0; press < 3; press++) await page.goBack();
    await expect(page.getByText(UNKNOWN)).toBeVisible();
    await expect(page).toHaveURL(shop.url);

    await button(page, "Reintentar").click();
    await expect(registeredSale(page)).toBeInViewport();
    expect(await salesOf(admin, shop)).toHaveLength(1);

    // Un atrás más es el de siempre: sale de Vender, sin mostrar ese cobro.
    await expect
      .poll(() => page.evaluate(() => "saleStep" in window.history.state))
      .toBe(false);
    await expect(registeredSale(page)).toBeInViewport();
    await page.goBack();
    await expect(panel(page)).toHaveCount(0);
    expect(await salesOf(admin, shop)).toHaveLength(1);
  });
});

test.describe("una sola venta en la base", () => {
  test("doble toque en Confirmar", async ({ page, tenant, admin }) => {
    const shop = await shopWithCart(page, admin, tenant);
    await openCheckout(page);
    await button(page, "Confirmar").dblclick();
    await expect(registeredSale(page)).toBeVisible();
    expect(await salesOf(admin, shop)).toHaveLength(1);
  });

  test("se perdió la respuesta: Reintentar la muestra registrada", async ({
    page,
    tenant,
    admin,
  }) => {
    const shop = await shopWithCart(page, admin, tenant);
    const id = await savedSaleId(page, shop.person, 2);
    let lost = 0;
    await page.route(shop.url, async (route) => {
      if (!isRegister(route.request()) || lost > 0) return route.fallback();
      lost += 1;
      // El servidor la registra y la respuesta no llega.
      await route.fetch();
      await route.abort("connectionreset");
    });
    await openCheckout(page);
    await button(page, "Confirmar").click();
    await expect(page.getByText(UNKNOWN)).toBeVisible();
    await expect(registeredSale(page)).toHaveCount(0);
    expect(await salesOf(admin, shop)).toHaveLength(1);

    await button(page, "Reintentar").click();
    await expect(registeredSale(page)).toBeVisible();
    expect(await salesOf(admin, shop)).toMatchObject([{ id }]);
  });

  test("recargar durante el envío la retoma sola", async ({
    page,
    tenant,
    admin,
  }) => {
    const shop = await shopWithCart(page, admin, tenant);
    const id = await savedSaleId(page, shop.person, 2);
    let held = 0;
    await page.route(shop.url, async (route) => {
      if (!isRegister(route.request()) || held > 0) return route.fallback();
      held += 1;
      // Registrada, y la respuesta queda en el aire. No se saca la ruta antes de
      // recargar: soltaría el pedido y la respuesta llegaría.
      await route.fetch();
    });
    await openCheckout(page);
    await button(page, "Confirmar").click();
    await expect.poll(async () => (await salesOf(admin, shop)).length).toBe(1);
    await expect(page.getByText("Registrando la venta…")).toBeVisible();
    await page.reload();
    await expect(registeredSale(page)).toBeVisible();
    await expect(saleLines(page)).toHaveCount(0);
    expect(await salesOf(admin, shop)).toMatchObject([{ id }]);
  });

  test("sin conexión no se manda, y al volver se cobra con los mismos pagos", async ({
    page,
    context,
    tenant,
    admin,
  }) => {
    const shop = await shopWithCart(page, admin, tenant);
    await openCheckout(page);
    await button(page, "Débito").click();
    await context.setOffline(true);
    await expect(page.getByText(/^Sin conexión/)).toBeVisible();
    await button(page, "Confirmar").click();
    await expect(
      page.getByText("No hay conexión: la venta no se mandó."),
    ).toBeVisible();
    await expect(page.getByLabel("Débito", { exact: true })).toBeVisible();
    expect(await salesOf(admin, shop)).toEqual([]);

    await context.setOffline(false);
    await button(page, "Confirmar").click();
    await expect(registeredSale(page)).toBeVisible();
    expect(await salesOf(admin, shop)).toMatchObject([
      { payments: [{ method_kind: "debit_card", amount: 2500 }] },
    ]);
  });
});

test("la caja se cierra durante el cobro: la venta entra en la caja nueva solo si se toca", async ({
  page,
  tenant,
  admin,
}) => {
  const shop = await shopWithCart(page, admin, tenant);
  const id = await savedSaleId(page, shop.person, 2);
  await openCheckout(page);
  await closeCash(shop);
  const newCash = await openCashFor(admin, tenant, shop.location, shop.person);

  await button(page, "Confirmar").click();
  const register = button(page, "Registrar en la caja nueva");
  await expect(register).toBeVisible();
  expect(await salesOf(admin, shop)).toEqual([]);
  await register.click();
  await expect(registeredSale(page)).toBeVisible();
  expect(await salesOf(admin, shop)).toMatchObject([
    { id, cash_session_id: newCash },
  ]);
});

test("la caja se cierra y no hay otra: avisa que hay una venta esperando y la retoma", async ({
  page,
  tenant,
  admin,
}) => {
  const shop = await shopWithCart(page, admin, tenant);
  const id = await savedSaleId(page, shop.person, 2);
  await openCheckout(page);
  await closeCash(shop);

  await button(page, "Confirmar").click();
  await expect(
    page.getByText("No hay una caja abierta en este local"),
  ).toBeVisible();
  await expect(page.getByText(/Hay una venta esperando/)).toBeVisible();

  await openCashFor(admin, tenant, shop.location, shop.person);
  await page.reload();
  await button(page, "Registrar en la caja nueva").click();
  await expect(registeredSale(page)).toBeVisible();
  expect(await salesOf(admin, shop)).toMatchObject([{ id }]);
});

test("360 px: el último producto se ve, y el cobro entra sin desplazar de costado", async ({
  page,
  isMobile,
  tenant,
  admin,
}) => {
  test.skip(!isMobile, "es el layout del celular");
  await page.setViewportSize({ width: 360, height: 640 });
  await shopWithCart(page, admin, tenant);
  await addByCode(page, CODES.yerba, "Yerba suave");
  await expect(saleLine(page, "Yerba suave")).toBeInViewport({ ratio: 1 });
  // Dentro de la pantalla no alcanza: la barra fija del total no puede taparlo.
  const line = await saleLine(page, "Yerba suave").boundingBox();
  const cancel = await button(page, "Cancelar venta").boundingBox();
  expect(line!.y + line!.height).toBeLessThanOrEqual(cancel!.y);
  expect((await button(page, "Cobrar").boundingBox())?.height).toBe(64);

  await openCheckout(page);
  await button(page, "Débito").click();
  // El monto del medio recién elegido queda a la vista, no detrás de la barra fija.
  const debit = page.getByLabel("Débito", { exact: true });
  const topOf = async (locator: Locator) =>
    (await locator.boundingBox())?.y ?? Number.NaN;
  await expect
    .poll(
      async () =>
        (await topOf(button(page, "Confirmar"))) - (await topOf(debit)),
    )
    .toBeGreaterThanOrEqual(52);
  // Cómo repartir el pago se ve sin deslizar: el botón y el efectivo en $ 0.
  const split = button(page, "Paga una parte en efectivo");
  const noCash = panel(page).getByText("Efectivo", { exact: true }).last();
  for (const visible of [debit, split, noCash]) {
    const box = await visible.boundingBox();
    expect(box!.y + box!.height).toBeLessThanOrEqual(
      await topOf(button(page, "Confirmar")),
    );
    await expect(visible).toBeInViewport({ ratio: 1 });
  }
  // Al escribir aparece el efectivo debajo, y el campo no se mueve de su lugar.
  await debit.tap();
  const before = await topOf(debit);
  await page.keyboard.type("2000", { delay: 50 });
  await expect(received(page)).toBeAttached();
  expect(Math.abs((await topOf(debit)) - before)).toBeLessThanOrEqual(1);
  await button(page, "Sumar un billete de $ 20.000").click();
  await expect(button(page, "Confirmar")).toBeInViewport({ ratio: 1 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(360);
  for (const control of await panel(page).getByRole("button").all()) {
    expect((await control.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  }
});
