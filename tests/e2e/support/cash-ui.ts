import type { Locator, Page } from "@playwright/test";
import type { SupabaseClient } from "@supabase/supabase-js";

import { newSaleId } from "@/shared/lib/ids";

import { connect } from "../../db/harness";
import { signInThroughUi } from "./auth-ui";
import { expect } from "./catalog-ui";
import { createPublishableClient } from "./supabase-admin";
import type {
  Role,
  Tenant,
  TenantLocation,
  TenantMember,
} from "./tenant-fixture";

// Pasos de la pantalla de caja (C-22, C-23). Todo va a un tenant descartable.

export type CashShop = {
  location: TenantLocation;
  person: TenantMember;
  url: string;
};

export async function shopWith(tenant: Tenant, role: Role): Promise<CashShop> {
  const location = await tenant.addLocation("Local Centro");
  const person = await tenant.addMember({
    role,
    locations: [location],
    fullName: "Ana Prueba",
  });
  return { location, person, url: `/l/${location.id}/caja` };
}

/** Ingresa por la pantalla, directo a la caja. */
export async function enterCash(page: Page, person: TenantMember, url: string) {
  await signInThroughUi(page, person, `/login?next=${encodeURIComponent(url)}`);
  await expect(page).toHaveURL(url);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Caja");
}

export const button = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: typeof name === "string" });
export const movements = (page: Page) =>
  page.getByRole("list", { name: "Movimientos" });
export const opened = (page: Page) =>
  page.getByRole("heading", { name: "Caja abierta" });

/** Abre una caja que nunca se cerró. */
export async function openCash(page: Page, amount: string) {
  await page.getByLabel("Monto inicial").fill(amount);
  await button(page, "Abrir la caja").click();
  await expect(opened(page)).toBeVisible();
}

/** La Data API con los permisos de la persona. */
export async function apiAs(person: TenantMember) {
  const client = createPublishableClient();
  const { error } = await client.auth.signInWithPassword({
    email: person.email,
    password: person.password,
  });
  expect(error).toBeNull();
  return client;
}

/** La sesión abierta del local. */
export async function openSessionId(
  client: SupabaseClient,
  locationId: string,
): Promise<string> {
  const { data, error } = await client
    .from("cash_sessions")
    .select("id")
    .eq("location_id", locationId)
    .eq("status", "open")
    .single();
  expect(error).toBeNull();
  return String(data?.id);
}

/** Vende con un solo medio, por la API. Devuelve el id y el error de la base. */
export async function sell(
  client: SupabaseClient,
  till: { readonly locationId: string; readonly sessionId: string },
  kind: "cash" | "qr_wallet" | "debit_card" | "bank_transfer",
  cents: number,
) {
  const method = await client
    .from("payment_methods")
    .select("id")
    .eq("kind", kind)
    .single();
  expect(method.error).toBeNull();
  const id = newSaleId();
  const { error } = await client.rpc("register_sale", {
    p_location_id: till.locationId,
    p_payload: {
      version: 1,
      id,
      cash_session_id: till.sessionId,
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
          payment_method_id: method.data?.id,
          method_kind: kind,
          amount_cents: cents,
          ...(kind === "cash" && { cash_received_cents: cents }),
        },
      ],
    },
  });
  return { id, error };
}

/**
 * Anula una venta y su pago en una transacción, directo en la base local: todavía nadie
 * puede anular por la API (llega con C-18), y la base no acepta una mitad sin la otra.
 */
export async function voidSale(saleId: string): Promise<void> {
  const db = await connect();
  try {
    await db.query("begin");
    const sale = await db.query(
      "update public.sales set status = 'voided', void_reason = 'Se equivocó' where id = $1",
      [saleId],
    );
    const payment = await db.query(
      "update public.payments set status = 'voided' where sale_id = $1",
      [saleId],
    );
    await db.query("commit");
    expect([sale.rowCount, payment.rowCount]).toEqual([1, 1]);
  } finally {
    await db.end();
  }
}

/** Tab hasta que el elemento reciba el foco. */
export async function tabTo(page: Page, target: Locator) {
  await expect(target).toBeVisible();
  for (let i = 0; i < 40; i += 1) {
    if (await target.evaluate((el) => el === document.activeElement)) return;
    await page.keyboard.press("Tab");
  }
  await expect(target).toBeFocused();
}

/** Un monto en cada formato en que podría viajar: centavos, pesos y "1.234,56". */
export function hasAmount(body: string, cents: number): boolean {
  const plain = (cents / 100).toFixed(2);
  const [whole = "", decimals = ""] = plain.split(".");
  const local = `${whole.replace(/\B(?=(\d{3})+$)/g, ".")},${decimals}`;
  return [String(cents), plain, local].some((shape) => body.includes(shape));
}

/** Todo entra en el ancho y cada control visible mide 44 px o más. */
export async function fitsPhone(page: Page, scope: Locator, width: number) {
  // Las hojas y los diálogos entran con una animación: se mide al terminar.
  await scope.evaluate((el) =>
    Promise.all(el.getAnimations().map((animation) => animation.finished)),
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
}
