// Carreras de `register_sale` (C-16, D2, D6, D12) con conexiones reales a la base
// local. Corre con `pnpm test:db:race`, como las del cierre (C-17). Cada caso se
// sincroniza con pg_blocking_pids, nunca con esperas fijas.

import type { Client } from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { newSaleId } from "@/shared/lib/ids";

import { releaseRaceResources, type RaceResources } from "./cleanup";
import {
  actAs,
  backendPid,
  beginAs,
  beginAsPostgres,
  connect,
  createCashFixture,
  dropCashFixture,
  insertCashSale,
  settle,
  terminate,
  waitUntilBlockedBy,
  type CashFixture,
} from "./harness";

let fixture: CashFixture;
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
  fixture = await createCashFixture(10_000);
  opened = { ...opened, fixture };
  a = await open();
  b = await open();
  observer = await open();
  opened = { ...opened, observer };
  pidA = await backendPid(a);
  opened = { ...opened, pids: [pidA] };
  pidB = await backendPid(b);
  opened = { ...opened, pids: [pidA, pidB] };
});

afterEach(async () => {
  await releaseRaceResources(opened, {
    terminate,
    end: (client) => client.end(),
    drop: dropCashFixture,
  });
});

/** Venta en efectivo de una línea manual: la misma que arma `insertCashSale`. */
function cashPayload(amount: number, id: string = newSaleId()) {
  return {
    version: 1,
    id,
    cash_session_id: fixture.sessionId,
    sold_at: new Date().toISOString(),
    total_cents: amount * 100,
    items: [
      {
        line_no: 1,
        item_type: "manual",
        description: "Ítem de prueba",
        quantity_milli: 1_000,
        unit_price_cents: amount * 100,
      },
    ],
    payments: [
      {
        payment_method_id: fixture.cashMethodId,
        method_kind: "cash",
        amount_cents: amount * 100,
        cash_received_cents: amount * 100,
      },
    ],
  };
}

type Registered = {
  id: string;
  sale_number: number;
  already_registered: boolean;
};

/** Llama a `register_sale` como el empleado, en una transacción que queda abierta. */
async function register(
  client: Client,
  payload: ReturnType<typeof cashPayload>,
): Promise<Registered> {
  await beginAs(client, fixture.employeeId);
  const { rows } = await client.query<{ result: Registered }>(
    "select public.register_sale($1::uuid, $2::jsonb) as result",
    [fixture.locationId, JSON.stringify(payload)],
  );
  const row = rows[0];
  if (row === undefined) throw new Error("register_sale no devolvió nada");
  return row.result;
}

const CLOSE_SQL =
  "select * from public.close_cash_session($1::uuid, $2::numeric, null, null, null)";

async function closeAsEmployee(client: Client, counted: number) {
  await beginAs(client, fixture.employeeId);
  return client.query<{ status: string; expected_cash: string }>(CLOSE_SQL, [
    fixture.sessionId,
    counted,
  ]);
}

/** Lo guardado: números de venta en orden, líneas, pagos y el contador del local. */
async function stored() {
  const { rows } = await observer.query<{
    numbers: number[];
    items: number;
    payments: number;
    last_number: number;
  }>(
    `select array(select s.sale_number from public.sales s where s.location_id = l.id order by 1) as numbers,
            (select count(*)::int from public.sale_items i where i.location_id = l.id) as items,
            (select count(*)::int from public.payments p where p.location_id = l.id) as payments,
            l.last_sale_number as last_number
       from public.locations l where l.id = $1`,
    [fixture.locationId],
  );
  return rows[0];
}

describe("la misma venta enviada dos veces a la vez", () => {
  it("el segundo envío espera al primero y devuelve su venta, sin gastar un número", async () => {
    const payload = cashPayload(1_000);
    const first = await register(a, payload);
    expect(first).toMatchObject({ sale_number: 1, already_registered: false });

    const retry = settle(register(b, payload));
    await waitUntilBlockedBy(observer, pidB, pidA, "reintento simultáneo");
    await a.query("commit");

    expect(await retry).toMatchObject({
      ok: true,
      value: { id: payload.id, sale_number: 1, already_registered: true },
    });
    await b.query("commit");
    expect(await stored()).toEqual({
      numbers: [1],
      items: 1,
      payments: 1,
      last_number: 1,
    });
  });

  it("si el primero se cancela, el segundo registra la venta con ese número", async () => {
    const payload = cashPayload(1_000);
    await register(a, payload);

    const retry = settle(register(b, payload));
    await waitUntilBlockedBy(observer, pidB, pidA, "reintento tras cancelar");
    await a.query("rollback");

    expect(await retry).toMatchObject({
      ok: true,
      value: { id: payload.id, sale_number: 1, already_registered: false },
    });
    await b.query("commit");
    expect(await stored()).toEqual({
      numbers: [1],
      items: 1,
      payments: 1,
      last_number: 1,
    });
  });

  it("si el segundo trae otro contenido, espera y recibe VT-E12 con el número", async () => {
    const payload = cashPayload(1_000);
    await register(a, payload);

    const other = settle(register(b, cashPayload(2_000, payload.id)));
    await waitUntilBlockedBy(observer, pidB, pidA, "mismo id, otra venta");
    await a.query("commit");

    const result = await other;
    expect(result.ok ? null : result.error).toEqual({
      code: "55000",
      hint: "VT-E12",
      detail: '{"sale_number": 1}',
    });
    await b.query("rollback");
    expect((await stored())?.numbers).toEqual([1]);
  });
});

describe("dos ventas distintas a la vez", () => {
  it("la segunda espera y toma el número siguiente", async () => {
    await register(a, cashPayload(1_000));

    const second = settle(register(b, cashPayload(2_000)));
    await waitUntilBlockedBy(observer, pidB, pidA, "numeración");
    await a.query("commit");

    expect(await second).toMatchObject({
      ok: true,
      value: { sale_number: 2, already_registered: false },
    });
    await b.query("commit");
    expect(await stored()).toEqual({
      numbers: [1, 2],
      items: 2,
      payments: 2,
      last_number: 2,
    });
  });
});

describe("venta contra el cierre de caja", () => {
  it("venta en curso y después el cierre: el cierre espera y la cuenta", async () => {
    await register(a, cashPayload(1_000));

    const closing = settle(closeAsEmployee(b, 11_000));
    await waitUntilBlockedBy(observer, pidB, pidA, "cierre contra venta");
    await a.query("commit");

    const result = await closing;
    expect(result.ok && result.value.rows[0]).toMatchObject({
      status: "closed",
      expected_cash: "11000.00",
    });
    await b.query("commit");
  });

  it("cierre en curso y después la venta: espera y recibe VT-E06, sin guardar nada", async () => {
    await closeAsEmployee(a, 10_000);

    const selling = settle(register(b, cashPayload(1_000)));
    await waitUntilBlockedBy(observer, pidB, pidA, "venta contra cierre");
    await a.query("commit");

    const result = await selling;
    expect(result.ok ? null : result.error).toMatchObject({
      code: "55000",
      hint: "VT-E06",
    });
    await b.query("rollback");
    expect(await stored()).toEqual({
      numbers: [],
      items: 0,
      payments: 0,
      last_number: 0,
    });
  });

  it("reintento de una venta que se registró mientras cerraban la caja: devuelve la venta, no VT-E06", async () => {
    // A tiene tomada la fila de la caja: el reintento busca la venta, no la encuentra
    // y queda frenado en el trigger que mira la caja. Recién ahí A registra la misma
    // venta, cierra con la función real y confirma todo junto.
    const payload = cashPayload(1_000);
    await beginAsPostgres(a);
    await a.query(
      "select 1 from public.cash_sessions where id = $1 for update",
      [fixture.sessionId],
    );
    const retry = settle(register(b, payload));
    await waitUntilBlockedBy(observer, pidB, pidA, "reintento frenado");

    await insertCashSale(a, fixture, 1_000, payload.id);
    await actAs(a, fixture.employeeId);
    await a.query(CLOSE_SQL, [fixture.sessionId, 11_000]);
    await a.query("commit");

    expect(await retry).toMatchObject({
      ok: true,
      value: { id: payload.id, sale_number: 1, already_registered: true },
    });
    await b.query("commit");
    expect(await stored()).toEqual({
      numbers: [1],
      items: 1,
      payments: 1,
      last_number: 1,
    });
  });
});
