import { beforeEach, describe, expect, it, vi } from "vitest";

import type { LocationContext, Role } from "@/features/tenancy";
import { createClient } from "@/shared/db/server";

import { getCashScreen } from "../queries";
import { readOpenCashSession } from "../server";
import { fakeClient, has } from "./fake-client";
import type { Query, Response } from "./fake-client";

// La pantalla de caja con Supabase simulado en el borde (C-22, D1, D3). Lo que decide
// la base está en los pgTAP 061, 080 y 082.

vi.mock("server-only", () => ({}));
vi.mock("@/shared/db/server");

const ORG = "org-1";
const LOCATION = "loc-1";
const NOW = new Date("2026-12-28T14:32:00Z");

const context = (role: Role = "owner", writable = true) =>
  ({
    user: { id: "u-ana" },
    organization: { id: ORG, writable },
    location: { id: LOCATION },
    role,
  }) as LocationContext;

const SESSION = {
  id: "s1",
  opened_at: "2026-12-28T12:32:00+00:00",
  opened_by: "u-ana",
  opening_float: 20000,
  opening_difference: 2000,
};

const MOVEMENT = {
  id: "v1",
  type: "supplier_payment",
  status: "voided",
  amount: 8000.5,
  description: null,
  occurred_at: "2026-12-28T13:00:00+00:00",
  created_by: "u-beto",
  void_reason: "Cargado dos veces",
  voided_by: "u-ana",
  suppliers: { name: "Distribuidora Sur" },
};

const total = (id: string, kind: string, name: string, amount: number) => ({
  payment_method_id: id,
  method_kind: kind,
  method_name: name,
  amount,
});

// 7.531,17 en efectivo; esperado 17.532,34; total vendido 11.531,17: no aparecen en
// ningún otro dato.
const OPEN_DATA: Record<string, unknown> = {
  cash_registers: { id: "r1" },
  locations: {
    timezone: null,
    organizations: { timezone: "America/Argentina/Mendoza" },
  },
  "cash_sessions:open": SESSION,
  "cash_sessions:closed": null,
  "rpc:cash_session_is_forgotten": false,
  cash_session_live_method_totals: [
    total("m1", "cash", "Efectivo", 7531.17),
    total("m2", "qr_wallet", "Mercado Pago", 4000),
  ],
  cash_session_balances: {
    cash_sales: 7531.17,
    deposits: 0,
    expenses: 9998.83,
    supplier_payments: 0,
    withdrawals: 0,
    refunds: 0,
    expected_cash: 17532.34,
  },
  cash_movements: [MOVEMENT],
  profiles: [
    { id: "u-ana", full_name: "Ana" },
    { id: "u-beto", full_name: "Beto" },
  ],
  suppliers: [{ id: "p1", name: "Distribuidora Sur" }],
};

const keyOf = (query: Query) =>
  query.target === "cash_sessions"
    ? `cash_sessions:${has(query, "eq", "status", "open") ? "open" : "closed"}`
    : query.target;

let queries: Query[];
function givenDatabase(
  data: Record<string, unknown>,
  respond?: (key: string, query: Query) => Response | undefined,
) {
  const fake = fakeClient((query) => {
    const key = keyOf(query);
    const special = respond?.(key, query);
    if (special !== undefined) return special;
    if (!(key in data)) throw new Error(`Consulta inesperada: ${key}`);
    return { data: data[key], error: null };
  });
  queries = fake.queries;
  vi.mocked(createClient).mockResolvedValue(fake.client);
  return fake.client;
}
const asked = () => queries.map(keyOf);

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  return () => vi.useRealTimers();
});

describe("getCashScreen sin caja abierta", () => {
  const closed = (session: object | null) =>
    givenDatabase({
      ...OPEN_DATA,
      "cash_sessions:open": null,
      "cash_sessions:closed": session,
    });

  it("sin ninguna caja activa no pregunta por sesiones", async () => {
    givenDatabase({ ...OPEN_DATA, cash_registers: null });

    expect(await getCashScreen(context())).toEqual({
      status: "no_register",
      writable: true,
      updatedAtLabel: "11:32",
    });
    expect(asked()).not.toContain("cash_sessions:open");
  });

  it("usa la caja activa más antigua del local", async () => {
    closed(null);
    await getCashScreen(context());

    const register = queries.find((q) => q.target === "cash_registers")!;
    expect(has(register, "eq", "organization_id", ORG)).toBe(true);
    expect(has(register, "eq", "location_id", LOCATION)).toBe(true);
    expect(has(register, "eq", "status", "active")).toBe(true);
    expect(register.steps.filter(([m]) => m === "order")).toEqual([
      ["order", "created_at", { ascending: true }],
      ["order", "id", { ascending: true }],
    ]);
    expect(has(register, "limit", 1)).toBe(true);
  });

  it("propone lo contado en el último cierre, elegido con el orden del trigger", async () => {
    closed({
      id: "s0",
      closed_at: "2026-12-28T02:05:00+00:00",
      closed_by: "u-beto",
      close_kind: "counted",
      counted_cash: 18000,
    });

    expect(await getCashScreen(context("employee"))).toEqual({
      status: "closed",
      writable: true,
      updatedAtLabel: "11:32",
      lastClose: {
        closedAtLabel: "27/12 23:05",
        closeKind: "counted",
        countedCashCents: 1_800_000,
        summarySessionId: null,
      },
    });
    const last = queries.find((q) => keyOf(q) === "cash_sessions:closed")!;
    expect(has(last, "eq", "register_id", "r1")).toBe(true);
    expect(has(last, "eq", "status", "closed")).toBe(true);
    expect(last.steps.filter(([m]) => m === "order")).toEqual([
      ["order", "closed_at", { ascending: false }],
      ["order", "opened_at", { ascending: false }],
    ]);
  });

  it("un cierre forzado no propone nada; la primera vez tampoco", async () => {
    closed({
      id: "s0",
      closed_at: "2026-12-28T02:05:00+00:00",
      closed_by: "u-ana",
      close_kind: "forced",
      counted_cash: null,
    });
    expect(await getCashScreen(context())).toMatchObject({
      lastClose: {
        closeKind: "forced",
        countedCashCents: null,
        summarySessionId: null,
      },
    });

    closed(null);
    expect(await getCashScreen(context())).toMatchObject({ lastClose: null });
  });

  it.each([
    ["owner", "u-beto", "s0"],
    ["manager", "u-beto", "s0"],
    ["employee", "u-ana", "s0"],
    ["employee", "u-beto", null],
  ] as const)(
    "el resumen del último cierre, %s con cierre de %s → %s; nunca el esperado",
    async (role, closedBy, summarySessionId) => {
      closed({
        id: "s0",
        closed_at: "2026-12-28T02:05:00+00:00",
        closed_by: closedBy,
        close_kind: "counted",
        counted_cash: 18000,
      });
      expect(await getCashScreen(context(role))).toMatchObject({
        lastClose: { summarySessionId },
      });
      const last = queries.find((q) => keyOf(q) === "cash_sessions:closed")!;
      expect(JSON.stringify(last.steps)).not.toMatch(/expected|difference/);
    },
  );
});

describe("getCashScreen con caja abierta", () => {
  it("el owner ve quién abrió, el esperado, los medios y los movimientos", async () => {
    givenDatabase(OPEN_DATA);
    const screen = await getCashScreen(context());

    expect(screen).toMatchObject({
      status: "open",
      suppliers: [{ id: "p1", name: "Distribuidora Sur" }],
      live: {
        sessionId: "s1",
        openedByName: "Ana",
        openedAtLabel: "hoy 09:32",
        openingFloatCents: 2_000_000,
        openingDifferenceCents: 200_000,
        forgotten: false,
        cash: "visible",
        breakdown: { cashSalesCents: 753_117, expectedCashCents: 1_753_234 },
        totalSoldCents: 1_153_117,
        movements: [
          {
            type: "supplier_payment",
            status: "voided",
            amountCents: 800_050,
            supplierName: "Distribuidora Sur",
            authorName: "Beto",
            voidReason: "Cargado dos veces",
            voidedByName: "Ana",
          },
        ],
      },
    });
  });

  it("para el employee ni se consulta el esperado, y no sale ningún número del efectivo", async () => {
    // La vista ya omite la fila de efectivo; acá llega igual, para probar la segunda barrera.
    givenDatabase(OPEN_DATA);
    const sent = JSON.stringify(await getCashScreen(context("employee")));

    expect(asked()).not.toContain("cash_session_balances");
    for (const secret of [
      "7531",
      "753117",
      "17532",
      "1753234",
      "11531",
      "1153117",
    ]) {
      expect(sent).not.toContain(secret);
    }
    expect(sent).not.toMatch(/breakdown|expected|totalSold|count/i);
    expect(sent).toContain("400000");
  });

  it("no pide la cantidad de pagos: es un dato que nadie muestra", async () => {
    givenDatabase(OPEN_DATA);
    await getCashScreen(context());
    const totals = queries.find(
      (q) => q.target === "cash_session_live_method_totals",
    )!;
    expect(JSON.stringify(totals.steps)).not.toContain("payments_count");
  });

  it("un perfil que no se puede leer queda sin nombre", async () => {
    givenDatabase({ ...OPEN_DATA, profiles: [] });
    expect(await getCashScreen(context("employee"))).toMatchObject({
      live: { openedByName: null, movements: [{ authorName: null }] },
    });
  });

  it("si el local tiene su zona horaria, manda sobre la de la organización", async () => {
    givenDatabase({
      ...OPEN_DATA,
      locations: {
        timezone: "America/Noronha",
        organizations: { timezone: "America/Argentina/Mendoza" },
      },
    });
    expect(await getCashScreen(context())).toMatchObject({
      updatedAtLabel: "12:32",
      live: { openedAtLabel: "hoy 10:32" },
    });
  });

  it("lee todos los movimientos aunque pasen el tope de la API", async () => {
    const page = (n: number, from: number) =>
      Array.from({ length: n }, (_, i) => ({
        ...MOVEMENT,
        id: `v${from + i}`,
      }));
    givenDatabase(OPEN_DATA, (key, query) => {
      if (key !== "cash_movements") return undefined;
      const first = has(query, "range", 0, 999);
      return { data: first ? page(1000, 0) : page(3, 1000), error: null };
    });
    const screen = await getCashScreen(context());
    expect(screen.status === "open" && screen.live.movements).toHaveLength(
      1003,
    );
  });

  it("si otro la cerró a mitad de la lectura, muestra la caja cerrada", async () => {
    let reads = 0;
    givenDatabase(OPEN_DATA, (key) => {
      if (key === "cash_session_balances") return { data: null, error: null };
      if (key === "cash_sessions:open") {
        return { data: reads++ === 0 ? SESSION : null, error: null };
      }
      return undefined;
    });
    expect(await getCashScreen(context())).toMatchObject({ status: "closed" });
  });

  it("si sigue abierta y falta el esperado, lanza en vez de mostrar cero", async () => {
    givenDatabase({ ...OPEN_DATA, cash_session_balances: null });
    await expect(getCashScreen(context())).rejects.toThrow();
  });

  it("no lee proveedores en un comercio suspendido: no hay nada para cargar", async () => {
    givenDatabase(OPEN_DATA);
    expect(await getCashScreen(context("owner", false))).toMatchObject({
      writable: false,
      suppliers: [],
    });
    expect(asked()).not.toContain("suppliers");
  });

  it.each([
    "cash_registers",
    "locations",
    "cash_sessions:open",
    "rpc:cash_session_is_forgotten",
    "cash_session_live_method_totals",
    "cash_session_balances",
    "cash_movements",
    "profiles",
    "suppliers",
  ])(
    "un error al leer %s lanza: nunca 'no hay caja abierta'",
    async (failing) => {
      givenDatabase(OPEN_DATA, (key) =>
        key === failing ? { data: null, error: { code: "57014" } } : undefined,
      );
      await expect(getCashScreen(context())).rejects.toBeDefined();
    },
  );
});

describe("readOpenCashSession (contrato con C-19)", () => {
  const input = { organizationId: ORG, locationId: LOCATION };

  it("la última sesión abierta del local, solo con id y hora", async () => {
    const client = givenDatabase({ "cash_sessions:open": SESSION });

    expect(await readOpenCashSession(client, input)).toStrictEqual({
      id: "s1",
      openedAt: "2026-12-28T12:32:00+00:00",
    });
    const [query] = queries;
    expect(query!.steps).toEqual([
      ["select", "id, opened_at"],
      ["eq", "organization_id", ORG],
      ["eq", "location_id", LOCATION],
      ["eq", "status", "open"],
      ["order", "opened_at", { ascending: false }],
      ["limit", 1],
      ["maybeSingle"],
    ]);
  });

  it("null si no hay, y lanza si la lectura falla", async () => {
    expect(
      await readOpenCashSession(
        givenDatabase({ "cash_sessions:open": null }),
        input,
      ),
    ).toBeNull();
    await expect(
      readOpenCashSession(
        givenDatabase({}, () => ({ data: null, error: { code: "42501" } })),
        input,
      ),
    ).rejects.toBeDefined();
  });
});
