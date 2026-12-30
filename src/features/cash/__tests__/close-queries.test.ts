import { beforeEach, describe, expect, it, vi } from "vitest";

import type { LocationContext, Role } from "@/features/tenancy";
import { createClient } from "@/shared/db/server";

import { getCashCloseSummary, getCloseScreen } from "../server";
import { fakeClient, has } from "./fake-client";
import type { Query, Response } from "./fake-client";

// Las lecturas del cierre con Supabase simulado en el borde (C-23, D1, D8).

vi.mock("server-only", () => ({}));
vi.mock("@/shared/db/server");

const ORG = "org-1";
const LOCATION = "loc-1";
const SESSION = "00000000-0000-4000-e300-000000000101";
const NOW = new Date("2026-12-28T17:30:00Z");

const context = (role: Role = "owner", userId = "u-ana", writable = true) =>
  ({
    user: { id: userId },
    organization: { id: ORG, writable },
    location: { id: LOCATION },
    role,
  }) as LocationContext;

let queries: Query[];
function givenDatabase(
  data: Record<string, unknown>,
  respond?: (key: string) => Response | undefined,
) {
  const keyOf = (query: Query) =>
    query.target === "cash_sessions"
      ? `cash_sessions:${has(query, "eq", "status", "open") ? "open" : "closed"}`
      : query.target;
  const fake = fakeClient((query) => {
    const key = keyOf(query);
    const special = respond?.(key);
    if (special !== undefined) return special;
    if (!(key in data)) throw new Error(`Consulta inesperada: ${key}`);
    return { data: data[key], error: null };
  });
  queries = fake.queries;
  vi.mocked(createClient).mockResolvedValue(fake.client);
}
const asked = (target: string) => queries.filter((q) => q.target === target);

const TIME_ZONE = {
  timezone: null,
  organizations: { timezone: "America/Argentina/Mendoza" },
};

beforeEach(() => {
  vi.clearAllMocks();
  queries = [];
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  return () => vi.useRealTimers();
});

describe("getCloseScreen", () => {
  const method = (id: string, kind: string, is_active = true) => ({
    id,
    kind,
    name: `Medio ${id}`,
    is_active,
  });
  const OPEN = {
    cash_registers: { id: "r1" },
    locations: TIME_ZONE,
    "cash_sessions:open": {
      id: SESSION,
      opened_at: "2026-12-28T11:10:00+00:00",
      opened_by: "u-ana",
      opening_float: 7531.17,
      opening_difference: null,
    },
    "cash_sessions:closed": null,
    payment_methods: [
      method("cash", "cash"),
      method("mp", "qr_wallet"),
      method("viejo", "other", false),
      method("con-cobros", "debit_card", false),
    ],
    cash_session_live_method_totals: [
      { payment_method_id: "cash" },
      { payment_method_id: "con-cobros" },
    ],
  };

  it.each(["owner", "manager", "employee"] as const)(
    "%s: solo la sesión y los medios que se pueden declarar, sin ningún monto",
    async (role) => {
      givenDatabase(OPEN);

      expect(await getCloseScreen(context(role))).toStrictEqual({
        status: "open",
        sessionId: SESSION,
        methods: [
          { id: "mp", name: "Medio mp" },
          { id: "con-cobros", name: "Medio con-cobros" },
        ],
      });
      expect(asked("cash_session_balances")).toHaveLength(0);
      const totals = JSON.stringify(
        asked("cash_session_live_method_totals")[0]!.steps,
      );
      expect(totals).not.toMatch(/amount|count/);
    },
  );

  it("sin caja abierta ofrece el último resumen solo a quien puede verlo", async () => {
    givenDatabase({
      ...OPEN,
      "cash_sessions:open": null,
      "cash_sessions:closed": {
        id: SESSION,
        closed_at: "2026-12-28T17:05:00+00:00",
        closed_by: "u-beto",
        close_kind: "counted",
        counted_cash: 12700,
      },
    });
    const summaryFor = async (role: Role, userId: string) =>
      (await getCloseScreen(context(role, userId))) as unknown;

    const visible = { status: "no_session", summarySessionId: SESSION };
    const hidden = { status: "no_session", summarySessionId: null };
    expect(await summaryFor("owner", "u-ana")).toStrictEqual(visible);
    expect(await summaryFor("employee", "u-beto")).toStrictEqual(visible);
    expect(await summaryFor("employee", "u-ana")).toStrictEqual(hidden);
  });

  it("sin caja activa no hay nada para cerrar", async () => {
    givenDatabase({ ...OPEN, cash_registers: null });
    expect(await getCloseScreen(context())).toStrictEqual({
      status: "no_session",
      summarySessionId: null,
    });
  });

  it("suspendido: ni pregunta por la caja", async () => {
    givenDatabase({});
    expect(await getCloseScreen(context("owner", "u-ana", false))).toEqual({
      status: "suspended",
    });
    expect(queries).toHaveLength(0);
  });

  it.each([
    "cash_registers",
    "cash_sessions:open",
    "payment_methods",
    "cash_session_live_method_totals",
  ])("un error al leer %s lanza: nunca 'no hay caja'", async (failing) => {
    givenDatabase(OPEN, (key) =>
      key === failing ? { data: null, error: { code: "57014" } } : undefined,
    );
    await expect(getCloseScreen(context())).rejects.toBeDefined();
  });
});

describe("getCashCloseSummary", () => {
  // El turno de 13 §6.2.
  const CLOSED = {
    id: SESSION,
    opened_at: "2026-12-28T11:10:00+00:00",
    opened_by: "u-ana",
    opening_float: 20000,
    closed_at: "2026-12-28T17:05:00+00:00",
    closed_by: "u-beto",
    counted_cash: 12700,
    cash_difference: -300,
    difference_note: "Vuelto mal dado",
    count_detail: {
      denominations: [
        { value: 10000, quantity: 1 },
        { value: 2000, quantity: 1 },
      ],
      loose: 700,
    },
    closing_snapshot: {
      breakdown: {
        cash_sales: 7500,
        deposits: 2000,
        expenses: 1500,
        supplier_payments: 10000,
        withdrawals: 5000,
        refunds: 0,
        expected_cash: 13000,
      },
      sales: {
        completed_count: 4,
        completed_total: 19700,
        voided_count: 1,
        voided_total: 1800,
      },
      movements: { deposit: 1 },
      tolerance: 0,
    },
  };
  const total = (
    id: string,
    kind: string,
    system: number,
    payments: number,
    declared: number | null = null,
  ) => ({
    payment_method_id: id,
    method_kind: kind,
    method_name: id,
    system_amount: system,
    payments_count: payments,
    declared_amount: declared,
    difference: declared === null ? null : declared - system,
  });
  const DATA = {
    "cash_sessions:closed": CLOSED,
    locations: TIME_ZONE,
    cash_session_method_totals: [
      total("Débito", "debit_card", 0, 0),
      total("Efectivo", "cash", 7500, 3),
      total("Fiado", "other", 0, 0, 0),
      total("Transferencia", "bank_transfer", 6000, 1, 5000),
    ],
    cash_movements: [
      {
        id: "v1",
        type: "expense",
        status: "voided",
        amount: 1500,
        description: "Pan",
        occurred_at: "2026-12-28T13:00:00+00:00",
        created_by: "u-beto",
        void_reason: "Dos veces",
        voided_by: "u-otro",
        suppliers: null,
      },
    ],
    profiles: [
      { id: "u-ana", full_name: "Ana" },
      { id: "u-beto", full_name: "Beto" },
    ],
  };

  it("sale de lo congelado, con nombres y la hora del local", async () => {
    givenDatabase(DATA);

    expect(await getCashCloseSummary(context(), SESSION)).toStrictEqual({
      sessionId: SESSION,
      openedAtLabel: "hoy 08:10",
      openedByName: "Ana",
      closedAtLabel: "hoy 14:05",
      closedAtDate: "28/12/2026 14:05",
      closedByName: "Beto",
      openingFloatCents: 2_000_000,
      breakdown: {
        cashSalesCents: 750_000,
        depositsCents: 200_000,
        expensesCents: 150_000,
        supplierPaymentsCents: 1_000_000,
        withdrawalsCents: 500_000,
        refundsCents: 0,
        expectedCashCents: 1_300_000,
      },
      countedCents: 1_270_000,
      differenceCents: -30_000,
      note: "Vuelto mal dado",
      countDetail: {
        denominations: [
          { valueCents: 1_000_000, quantity: 1 },
          { valueCents: 200_000, quantity: 1 },
        ],
        looseCents: 70_000,
      },
      sales: {
        completedCount: 4,
        completedCents: 1_970_000,
        voidedCount: 1,
        voidedCents: 180_000,
      },
      // Efectivo primero; sin cobros ni monto declarado no se lista.
      methods: [
        {
          id: "Efectivo",
          name: "Efectivo",
          systemCents: 750_000,
          declaredCents: null,
          differenceCents: null,
        },
        {
          id: "Fiado",
          name: "Fiado",
          systemCents: 0,
          declaredCents: 0,
          differenceCents: 0,
        },
        {
          id: "Transferencia",
          name: "Transferencia",
          systemCents: 600_000,
          declaredCents: 500_000,
          differenceCents: -100_000,
        },
      ],
      movements: [
        {
          id: "v1",
          type: "expense",
          status: "voided",
          amountCents: 150_000,
          description: "Pan",
          supplierName: null,
          occurredAtLabel: "hoy 10:00",
          authorName: "Beto",
          voidReason: "Dos veces",
          voidedByName: null,
        },
      ],
    });
    // Nada en vivo: lo congelado no se recalcula.
    expect(asked("cash_session_balances")).toHaveLength(0);
    expect(asked("payments")).toHaveLength(0);
  });

  it("pide el cierre contado de ESE local y de esa organización", async () => {
    givenDatabase(DATA);
    await getCashCloseSummary(context(), SESSION);
    const [query] = asked("cash_sessions");
    for (const [column, value] of [
      ["id", SESSION],
      ["organization_id", ORG],
      ["location_id", LOCATION],
      ["status", "closed"],
      ["close_kind", "counted"],
    ]) {
      expect(has(query!, "eq", column, value), column).toBe(true);
    }
  });

  it("un cierre sin detalle ni nota", async () => {
    givenDatabase({
      ...DATA,
      "cash_sessions:closed": {
        ...CLOSED,
        count_detail: null,
        difference_note: null,
      },
    });
    expect(await getCashCloseSummary(context(), SESSION)).toMatchObject({
      countDetail: null,
      note: null,
    });
  });

  it("quien cerró lo ve; otro empleado recibe null y no se lee nada más", async () => {
    givenDatabase(DATA);
    expect(
      await getCashCloseSummary(context("employee", "u-beto"), SESSION),
    ).not.toBeNull();

    givenDatabase(DATA);
    expect(
      await getCashCloseSummary(context("employee", "u-ana"), SESSION),
    ).toBeNull();
    expect(queries.map((q) => q.target)).toEqual(["cash_sessions"]);
  });

  it("abierta, forzada, de otro local o inexistente → null", async () => {
    givenDatabase({ "cash_sessions:closed": null });
    expect(await getCashCloseSummary(context(), SESSION)).toBeNull();
  });

  it("un id que no es un id → null sin preguntar", async () => {
    givenDatabase({});
    expect(await getCashCloseSummary(context(), "../x")).toBeNull();
    expect(queries).toHaveLength(0);
  });

  it("un snapshot con otra forma lanza: nunca muestra números inventados", async () => {
    givenDatabase({
      ...DATA,
      "cash_sessions:closed": { ...CLOSED, closing_snapshot: { sales: {} } },
    });
    await expect(getCashCloseSummary(context(), SESSION)).rejects.toThrow(
      "cash_sessions",
    );
  });
});
