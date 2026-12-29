// Carrera sobre un precio en $ 0 (C-19, D9) con conexiones reales a la base local.
// pgTAP usa una sola conexión y no puede probar que la segunda persona ESPERA a la
// primera y se encuentra el precio ya puesto.

import type { Client } from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { releaseRaceResources, type RaceResources } from "./cleanup";
import {
  backendPid,
  beginAs,
  connect,
  createCashFixture,
  dropCashFixture,
  settle,
  terminate,
  waitUntilBlockedBy,
  type CashFixture,
} from "./harness";

let fixture: CashFixture;
let productId: string;
let a: Client;
let b: Client;
let observer: Client;
let pidA: number;
let pidB: number;
let opened: RaceResources<Client, CashFixture>;

async function open(): Promise<Client> {
  const client = await connect();
  opened = { ...opened, clients: [...opened.clients, client] };
  return client;
}

beforeEach(async () => {
  opened = { fixture: undefined, clients: [], observer: undefined, pids: [] };
  fixture = await createCashFixture();
  opened = { ...opened, fixture };
  a = await open();
  b = await open();
  observer = await open();
  opened = { ...opened, observer };
  pidA = await backendPid(a);
  opened = { ...opened, pids: [pidA] };
  pidB = await backendPid(b);
  opened = { ...opened, pids: [pidA, pidB] };

  const { rows } = await observer.query<{ id: string }>(
    "insert into public.products (organization_id, name, sale_price) values ($1, 'En cero', 0) returning id",
    [fixture.organizationId],
  );
  productId = rows[0]?.id ?? "";
});

afterEach(async () => {
  await releaseRaceResources(opened, {
    terminate,
    end: (client) => client.end(),
    drop: dropCashFixture,
  });
});

async function setPrice(client: Client, userId: string, price: number) {
  await beginAs(client, userId);
  return client.query(
    "select public.set_initial_sale_price($1::uuid, $2::numeric)",
    [productId, price],
  );
}

async function updatePrice(client: Client, userId: string, price: number) {
  await beginAs(client, userId);
  return client.query(
    "update public.products set sale_price = $2::numeric where id = $1::uuid",
    [productId, price],
  );
}

async function stored() {
  const { rows } = await observer.query<{
    price: string;
    corrections: number;
  }>(
    `select p.sale_price as price,
            (select count(*)::int from public.price_changes c
              where c.product_id = p.id and c.old_price is not null) as corrections
       from public.products p where p.id = $1`,
    [productId],
  );
  return rows[0];
}

describe("dos personas corrigen el mismo $ 0 a la vez", () => {
  it("por la función: la segunda espera y recibe 55000", async () => {
    await setPrice(a, fixture.employeeId, 850);

    const second = settle(setPrice(b, fixture.ownerId, 990));
    await waitUntilBlockedBy(observer, pidB, pidA, "dos correcciones");
    await a.query("commit");

    const result = await second;
    expect(result.ok ? null : result.error.code).toBe("55000");
    await b.query("rollback");
    expect(await stored()).toEqual({ price: "850.00", corrections: 1 });
  });

  it("por UPDATE directo del empleado: la guardia ve el precio ya puesto", async () => {
    await setPrice(a, fixture.ownerId, 850);

    const second = settle(updatePrice(b, fixture.employeeId, 990));
    await waitUntilBlockedBy(observer, pidB, pidA, "UPDATE contra corrección");
    await a.query("commit");

    const result = await second;
    expect(result.ok ? null : result.error.code).toBe("42501");
    await b.query("rollback");
    expect(await stored()).toEqual({ price: "850.00", corrections: 1 });
  });
});
