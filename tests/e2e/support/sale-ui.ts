import type { Locator, Page } from "@playwright/test";
import type { SupabaseClient } from "@supabase/supabase-js";

import { signInThroughUi } from "./auth-ui";
import { expect, hydrated, seedProduct } from "./catalog-ui";
import type { SeededProduct } from "./catalog-ui";
import { createPublishableClient } from "./supabase-admin";
import type {
  Role,
  Tenant,
  TenantLocation,
  TenantMember,
} from "./tenant-fixture";

// Pasos de la pantalla de venta (C-19). Todo va a un tenant descartable.

export type SaleShop = {
  readonly location: TenantLocation;
  readonly person: TenantMember;
  readonly url: string;
};

/** Abre la caja directo en la base: estos tests no prueban la pantalla de caja. */
export async function openCashFor(
  admin: SupabaseClient,
  tenant: Tenant,
  location: TenantLocation,
  person: TenantMember,
): Promise<string> {
  const register = await admin
    .from("cash_registers")
    .select("id")
    .eq("location_id", location.id)
    .single();
  expect(register.error).toBeNull();
  const session = await admin
    .from("cash_sessions")
    .insert({
      organization_id: tenant.organization.id,
      location_id: location.id,
      register_id: register.data?.id,
      opening_float: 5000,
      opened_by: person.id,
    })
    .select("id")
    .single();
  expect(session.error).toBeNull();
  return String(session.data?.id);
}

/** Cierra la caja abierta del local con la sesión de la persona, como otro aparato. */
export async function closeCash({
  location,
  person,
}: Pick<SaleShop, "location" | "person">): Promise<void> {
  const client = createPublishableClient();
  const signIn = await client.auth.signInWithPassword({
    email: person.email,
    password: person.password,
  });
  expect(signIn.error).toBeNull();
  const session = await client
    .from("cash_sessions")
    .select("id")
    .eq("location_id", location.id)
    .eq("status", "open")
    .single();
  expect(session.error).toBeNull();
  const closed = await client.rpc("close_cash_session", {
    p_session_id: session.data?.id,
    p_counted_cash: 5000,
  });
  expect(closed.error).toBeNull();
}

/** Un local con una persona y, salvo `cash: false`, con la caja abierta. */
export async function saleShop(
  admin: SupabaseClient,
  tenant: Tenant,
  options: { role?: Role; cash?: boolean } = {},
): Promise<SaleShop> {
  const location = await tenant.addLocation("Local Centro");
  const person = await tenant.addMember({
    role: options.role ?? "employee",
    locations: [location],
    fullName: "Ana Prueba",
  });
  if (options.cash !== false) {
    await openCashFor(admin, tenant, location, person);
  }
  return { location, person, url: `/l/${location.id}/vender` };
}

export const CODES = {
  alfajor: "7790001000019",
  agua: "7791234567898",
  yerba: "7790002000025",
} as const;

/** Tres productos con código y uno por peso. */
export async function seedSaleProducts(
  admin: SupabaseClient,
  orgId: string,
): Promise<readonly SeededProduct[]> {
  return Promise.all([
    seedProduct(admin, orgId, {
      name: "Alfajor triple",
      salePrice: 1500,
      barcode: CODES.alfajor,
    }),
    seedProduct(admin, orgId, {
      name: "Agua mineral",
      salePrice: 1000,
      barcode: CODES.agua,
    }),
    seedProduct(admin, orgId, {
      name: "Yerba suave",
      salePrice: 5200,
      barcode: CODES.yerba,
    }),
    seedProduct(admin, orgId, {
      name: "Queso de máquina",
      salePrice: 11000,
      unit: "kg",
    }),
  ]);
}

/** Ingresa directo a la pantalla de venta. */
export async function enterSale(
  page: Page,
  person: TenantMember,
  url: string,
): Promise<void> {
  await signInThroughUi(page, person, `/login?next=${encodeURIComponent(url)}`);
  await expect(page).toHaveURL(url);
}

export const button = (page: Page, name: string): Locator =>
  page.getByRole("button", { name, exact: true });
export const codeField = (page: Page): Locator =>
  page.getByLabel("Código de barras");
export const saleLines = (page: Page): Locator =>
  page
    .getByRole("list", { name: "Productos de la venta" })
    .getByRole("listitem");
export const saleLine = (page: Page, name: string): Locator =>
  saleLines(page).filter({ hasText: name });
export const saleTotal = (page: Page): Locator =>
  page.getByRole("group", { name: "Total de la venta" });
export const lineQuantity = (page: Page, name: string): Locator =>
  saleLine(page, name).locator('[data-line="quantity"]');

/** Agrega por código, escrito en el campo, y espera a que la línea esté. */
export async function addByCode(
  page: Page,
  code: string,
  name: string,
): Promise<void> {
  const field = await hydrated(codeField(page));
  await expect(field).toBeEnabled();
  await field.fill(code);
  await field.press("Enter");
  await expect(saleLine(page, name)).toHaveCount(1);
}

export type SavedSale = { userId: string; saleId: string; lines: number };

/** Las ventas guardadas en el navegador, sin crear la base si no existe. */
export async function savedSales(page: Page): Promise<SavedSale[]> {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase | null>((resolve) => {
      const request = indexedDB.open("pos-cart");
      request.onupgradeneeded = () => request.transaction?.abort();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    });
    if (db === null) return [];
    try {
      const rows = await new Promise<
        { userId: string; cart: { saleId: string; lines: unknown[] } }[]
      >((resolve, reject) => {
        const read = db.transaction("carts").objectStore("carts").getAll();
        read.onsuccess = () => resolve(read.result);
        read.onerror = () => reject(read.error);
      });
      return rows.map(({ userId, cart }) => ({
        userId,
        saleId: cart.saleId,
        lines: cart.lines.length,
      }));
    } finally {
      db.close();
    }
  });
}

/** Espera a que quede guardada la venta de la persona con esa cantidad de líneas. */
export async function savedSaleId(
  page: Page,
  person: TenantMember,
  lines: number,
): Promise<string> {
  const own = async () =>
    (await savedSales(page)).find((sale) => sale.userId === person.id);
  await expect.poll(async () => (await own())?.lines).toBe(lines);
  return (await own())?.saleId ?? "";
}
