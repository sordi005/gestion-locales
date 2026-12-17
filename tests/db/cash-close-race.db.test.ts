// Carreras del cierre de caja (C-17, D4, D6, D10) con dos conexiones reales a
// la base local. Corre con `pnpm test:db:race` (no con `pnpm test`): necesita
// el Supabase local levantado y confirma datos de verdad, que borra al final.
//
// Cada caso: A hace su parte sin confirmar, B arranca la suya, se comprueba con
// pg_blocking_pids que B espera a A, A confirma y se mira el resultado de B.

import type { Client } from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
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
import { releaseRaceResources, type RaceResources } from "./cleanup";

let fixture: CashFixture;
let a: Client;
let b: Client;
let observer: Client;
let pidA: number;
let pidB: number;

// Lo que el beforeEach llegó a armar: si se corta a mitad (por ejemplo, falla
// un connect()), el afterEach limpia solo eso y llega igual a borrar el fixture.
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

const CLOSE_SQL =
  "select * from public.close_cash_session($1::uuid, $2::numeric, null, null, $3::text)";

async function closeAs(
  client: Client,
  userId: string,
  counted: number,
  note: string | null = null,
) {
  await beginAs(client, userId);
  return client.query<{
    status: string;
    expected_cash: string;
    counted_cash: string;
  }>(CLOSE_SQL, [fixture.sessionId, counted, note]);
}

async function sessionRow() {
  const { rows } = await observer.query<{
    status: string;
    expected_cash: string | null;
    counted_cash: string | null;
  }>(
    "select status, expected_cash, counted_cash from public.cash_sessions where id = $1",
    [fixture.sessionId],
  );
  return rows[0];
}

async function insertExpense(client: Client, amount: number): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    `insert into public.cash_movements (organization_id, location_id, cash_session_id, type, amount, description)
     values ($1, $2, $3, 'expense', $4, 'Gasto de prueba') returning id`,
    [fixture.organizationId, fixture.locationId, fixture.sessionId, amount],
  );
  return rows[0]?.id ?? "";
}

describe("venta contra cierre", () => {
  it("venta en curso y después el cierre: el cierre espera y cuenta la venta", async () => {
    await beginAsPostgres(a);
    await insertCashSale(a, fixture, 1_000);

    const closing = settle(closeAs(b, fixture.employeeId, 11_000));
    await waitUntilBlockedBy(
      observer,
      pidB,
      pidA,
      "cierre contra venta en curso",
    );
    await a.query("commit");

    const result = await closing;
    expect(result.ok).toBe(true);
    await b.query("commit");
    expect(await sessionRow()).toEqual({
      status: "closed",
      expected_cash: "11000.00",
      counted_cash: "11000.00",
    });
  });

  it("venta en curso que se deshace: el cierre espera y no la cuenta", async () => {
    await beginAsPostgres(a);
    await insertCashSale(a, fixture, 1_000);

    const closing = settle(closeAs(b, fixture.employeeId, 10_000));
    await waitUntilBlockedBy(
      observer,
      pidB,
      pidA,
      "cierre contra venta que se deshace",
    );
    await a.query("rollback");

    const result = await closing;
    expect(result.ok).toBe(true);
    await b.query("commit");
    expect(await sessionRow()).toEqual({
      status: "closed",
      expected_cash: "10000.00",
      counted_cash: "10000.00",
    });
  });

  it("cierre en curso y después una venta: la venta espera y se rechaza con VT-E06", async () => {
    await closeAs(a, fixture.employeeId, 10_000);

    await beginAsPostgres(b);
    const selling = settle(insertCashSale(b, fixture, 1_000));
    await waitUntilBlockedBy(
      observer,
      pidB,
      pidA,
      "venta contra cierre en curso",
    );
    await a.query("commit");

    const result = await selling;
    expect(result.ok ? null : result.error).toMatchObject({
      code: "55000",
      hint: "VT-E06",
    });
    await b.query("rollback");
    expect(await sessionRow()).toEqual({
      status: "closed",
      expected_cash: "10000.00",
      counted_cash: "10000.00",
    });
  });

  it("dos cierres a la vez: el segundo espera, recibe CJ-E04 y quedan los números del primero", async () => {
    await closeAs(a, fixture.employeeId, 10_000);

    const second = settle(closeAs(b, fixture.managerId, 9_000, "Otro conteo"));
    await waitUntilBlockedBy(observer, pidB, pidA, "cierre contra cierre");
    await a.query("commit");

    const result = await second;
    expect(result.ok ? null : result.error).toMatchObject({
      code: "55000",
      hint: "CJ-E04",
      detail: fixture.sessionId,
    });
    await b.query("rollback");
    expect(await sessionRow()).toEqual({
      status: "closed",
      expected_cash: "10000.00",
      counted_cash: "10000.00",
    });
  });
});

describe("movimiento contra cierre", () => {
  it("movimiento en curso y después el cierre: el cierre espera y descuenta el gasto", async () => {
    await beginAs(a, fixture.managerId);
    await insertExpense(a, 500);

    const closing = settle(closeAs(b, fixture.employeeId, 9_500));
    await waitUntilBlockedBy(
      observer,
      pidB,
      pidA,
      "cierre contra movimiento en curso",
    );
    await a.query("commit");

    const result = await closing;
    expect(result.ok).toBe(true);
    await b.query("commit");
    expect(await sessionRow()).toEqual({
      status: "closed",
      expected_cash: "9500.00",
      counted_cash: "9500.00",
    });
  });

  it("cierre en curso y después un movimiento: el gasto espera y se rechaza con CJ-E04", async () => {
    await closeAs(a, fixture.employeeId, 10_000);

    await beginAs(b, fixture.managerId);
    const moving = settle(insertExpense(b, 500));
    await waitUntilBlockedBy(
      observer,
      pidB,
      pidA,
      "movimiento contra cierre en curso",
    );
    await a.query("commit");

    const result = await moving;
    expect(result.ok ? null : result.error).toMatchObject({
      code: "55000",
      hint: "CJ-E04",
    });
    await b.query("rollback");
    const { rows } = await observer.query(
      "select count(*)::int as n from public.cash_movements where cash_session_id = $1",
      [fixture.sessionId],
    );
    expect(rows[0]).toEqual({ n: 0 });
  });
});

describe("anulación de movimiento contra cierre", () => {
  let expenseId: string;

  beforeEach(async () => {
    // Un gasto de $500 ya confirmado: esperado $9.500.
    await beginAs(a, fixture.managerId);
    expenseId = await insertExpense(a, 500);
    await a.query("commit");
  });

  async function voidExpense(client: Client) {
    return client.query(
      "update public.cash_movements set status = 'voided', void_reason = 'Cargado dos veces' where id = $1",
      [expenseId],
    );
  }

  async function expenseStatus() {
    const { rows } = await observer.query<{ status: string }>(
      "select status from public.cash_movements where id = $1",
      [expenseId],
    );
    return rows[0]?.status;
  }

  it("anulación en curso y después el cierre: el cierre espera y no descuenta el gasto anulado", async () => {
    await beginAs(a, fixture.managerId);
    await voidExpense(a);

    const closing = settle(closeAs(b, fixture.employeeId, 10_000));
    await waitUntilBlockedBy(
      observer,
      pidB,
      pidA,
      "cierre contra anulación en curso",
    );
    await a.query("commit");

    const result = await closing;
    expect(result.ok).toBe(true);
    await b.query("commit");
    expect(await sessionRow()).toEqual({
      status: "closed",
      expected_cash: "10000.00",
      counted_cash: "10000.00",
    });
  });

  it("cierre en curso y después la anulación: espera, se rechaza con CJ-E04 y el gasto sigue registrado", async () => {
    await closeAs(a, fixture.employeeId, 9_500);

    await beginAs(b, fixture.managerId);
    const voiding = settle(voidExpense(b));
    await waitUntilBlockedBy(
      observer,
      pidB,
      pidA,
      "anulación contra cierre en curso",
    );
    await a.query("commit");

    const result = await voiding;
    expect(result.ok ? null : result.error).toMatchObject({
      code: "55000",
      hint: "CJ-E04",
    });
    await b.query("rollback");
    expect(await expenseStatus()).toBe("registered");
    expect(await sessionRow()).toEqual({
      status: "closed",
      expected_cash: "9500.00",
      counted_cash: "9500.00",
    });
  });
});
