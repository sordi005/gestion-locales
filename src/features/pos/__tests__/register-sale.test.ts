import { beforeEach, describe, expect, it, vi } from "vitest";

import { requireLocationContext } from "@/features/tenancy/server";
import { createClient } from "@/shared/db/server";

import { registerSale } from "../actions";
import type { SalePayload } from "../domain/sale-payload";

// `registerSale` con Supabase simulado en el borde (C-16, D5, D9). Lo que decide la
// base está en el pgTAP 074 y en las carreras; acá, el orden de los pasos y que no
// salga nada de más.

vi.mock("server-only", () => ({}));
vi.mock("@/shared/db/server");
vi.mock("@/features/tenancy/server", () => ({
  requireLocationContext: vi.fn(),
}));

const ORG_ID = "0190a000-0000-4000-8000-000000000001";
const LOCATION_ID = "0190a000-0000-4000-8000-000000000002";
const CASH_ID = "0190a000-0000-4000-8000-0000000000c1";
const OTHER_ID = "0190a000-0000-4000-8000-0000000000c2";
const SALE_ID = "01a1660e-ac00-7000-8000-000000000000";

const PAYLOAD: SalePayload = {
  version: 1,
  id: SALE_ID,
  cash_session_id: "0190a000-0000-4000-8000-0000000000aa",
  sold_at: "2026-12-18T15:00:00.000Z",
  total_cents: 330000,
  items: [
    {
      line_no: 1,
      item_type: "product",
      product_id: "0190a000-0000-4000-8000-0000000000b1",
      quantity_milli: 2000,
      unit_price_cents: 150000,
      price_source: "catalog",
    },
    {
      line_no: 2,
      item_type: "manual",
      description: "Fotocopias",
      quantity_milli: 1000,
      unit_price_cents: 30000,
    },
  ],
  payments: [
    {
      payment_method_id: OTHER_ID,
      method_kind: "other",
      amount_cents: 165000,
      reference: "Marta",
    },
    {
      payment_method_id: CASH_ID,
      method_kind: "cash",
      amount_cents: 165000,
      cash_received_cents: 200000,
    },
  ],
};

const REGISTERED = {
  id: SALE_ID,
  sale_number: 7,
  status: "completed",
  sold_at: "2026-12-18T15:00:00+00:00",
  cash_session_id: PAYLOAD.cash_session_id,
  total_cents: 330000,
  change_cents: 35000,
  already_registered: false,
};

const methodRow = (id: string, kind: string, overrides = {}) => ({
  id,
  name: "Medio",
  kind,
  requires_reference: false,
  sort_order: 1,
  is_active: true,
  ...overrides,
});

type Response = { data: unknown; error: unknown };

const steps: string[] = [];
const rpc = vi.fn<(fn: string, args: unknown) => Promise<Response>>();
const readMethods =
  vi.fn<(column: string, value: string) => Promise<Response>>();
let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.clearAllMocks();
  steps.length = 0;
  vi.mocked(requireLocationContext).mockImplementation(async () => {
    steps.push("guard");
    return { organization: { id: ORG_ID, writable: true } } as Awaited<
      ReturnType<typeof requireLocationContext>
    >;
  });
  readMethods.mockImplementation(async () => {
    steps.push("methods");
    return {
      data: [methodRow(CASH_ID, "cash"), methodRow(OTHER_ID, "other")],
      error: null,
    };
  });
  rpc.mockImplementation(async () => {
    steps.push("rpc");
    return { data: REGISTERED, error: null };
  });
  vi.mocked(createClient).mockResolvedValue({
    from: (table: string) => {
      expect(table).toBe("payment_methods");
      return { select: () => ({ eq: readMethods }) };
    },
    rpc,
  } as unknown as Awaited<ReturnType<typeof createClient>>);
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});

const logged = () => JSON.stringify(consoleError.mock.calls);

describe("registerSale", () => {
  it("controla el acceso, lee los medios y registra, en ese orden", async () => {
    const result = await registerSale(LOCATION_ID, PAYLOAD);

    expect(steps).toEqual(["guard", "methods", "rpc"]);
    expect(requireLocationContext).toHaveBeenCalledWith(LOCATION_ID);
    expect(readMethods).toHaveBeenCalledWith("organization_id", ORG_ID);
    expect(rpc).toHaveBeenCalledWith("register_sale", {
      p_location_id: LOCATION_ID,
      p_payload: PAYLOAD,
    });
    expect(result).toEqual({
      ok: true,
      value: {
        id: SALE_ID,
        saleNumber: 7,
        status: "completed",
        soldAt: "2026-12-18T15:00:00+00:00",
        totalCents: 330000,
        changeCents: 35000,
        alreadyRegistered: false,
      },
    });
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("sin acceso al local no toca la base", async () => {
    vi.mocked(requireLocationContext).mockRejectedValue(
      new Error("NEXT_HTTP_ERROR_FALLBACK;404"),
    );

    await expect(registerSale(LOCATION_ID, PAYLOAD)).rejects.toThrow("404");
    expect(createClient).not.toHaveBeenCalled();
  });

  it.each<[string, unknown, string]>([
    ["una clave de más", { ...PAYLOAD, discount: 1 }, "VT-E03"],
    ["nada", null, "VT-E03"],
    ["pagos que no son una lista", { ...PAYLOAD, payments: "x" }, "PA-E07"],
  ])("%s: forma inválida, sin leer nada", async (_label, payload, code) => {
    const result = await registerSale(LOCATION_ID, payload as SalePayload);

    expect(!result.ok && result.error).toMatchObject({
      code,
      details: { reason: "invalid_shape" },
    });
    expect(steps).toEqual(["guard"]);
  });

  it("el total manipulado no llega a la RPC", async () => {
    const result = await registerSale(LOCATION_ID, {
      ...PAYLOAD,
      total_cents: 300000,
    });

    expect(!result.ok && result.error.code).toBe("VT-E07");
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["PA-E05: el medio se desactivó", { is_active: false }, undefined],
    ["PA-E05: el medio ya no está", null, undefined],
    ["PA-E06: ahora pide referencia", { requires_reference: true }, null],
  ])(
    "%s, pero la venta pudo registrarse antes: decide la RPC",
    async (_label, overrides, reference) => {
      readMethods.mockResolvedValue({
        data: [
          methodRow(CASH_ID, "cash"),
          ...(overrides === null
            ? []
            : [methodRow(OTHER_ID, "other", overrides)]),
        ],
        error: null,
      });
      rpc.mockResolvedValue({
        data: { ...REGISTERED, already_registered: true },
        error: null,
      });
      const [first, cash] = PAYLOAD.payments;
      const payload =
        reference === null
          ? ({
              ...PAYLOAD,
              payments: [{ ...first, reference: null }, cash],
            } as SalePayload)
          : PAYLOAD;

      const result = await registerSale(LOCATION_ID, payload);

      expect(rpc).toHaveBeenCalledOnce();
      expect(result.ok && result.value.alreadyRegistered).toBe(true);
    },
  );

  it("un rechazo de la base llega con su código y sus detalles, sin loguear", async () => {
    rpc.mockResolvedValue({
      data: null,
      error: {
        code: "22023",
        hint: "VT-E05",
        details: '{"line_no": 1}',
        message: "Marta",
      },
    });

    const result = await registerSale(LOCATION_ID, PAYLOAD);

    expect(!result.ok && result.error).toMatchObject({
      code: "VT-E05",
      details: { line_no: 1 },
    });
    expect(JSON.stringify(result)).not.toContain("Marta");
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("si falla la lectura de los medios: VT-E13 sin llamar a la RPC", async () => {
    readMethods.mockResolvedValue({
      data: null,
      error: { code: "57014", message: "Marta" },
    });

    const result = await registerSale(LOCATION_ID, PAYLOAD);

    expect(!result.ok && result.error.code).toBe("VT-E13");
    expect(rpc).not.toHaveBeenCalled();
    expect(logged()).toContain("57014");
    expect(logged()).not.toContain("Marta");
  });

  it("medios con una forma inesperada: VT-E13 sin llamar a la RPC", async () => {
    readMethods.mockResolvedValue({
      data: [methodRow(CASH_ID, "Marta")],
      error: null,
    });

    const result = await registerSale(LOCATION_ID, PAYLOAD);

    expect(!result.ok && result.error.code).toBe("VT-E13");
    expect(rpc).not.toHaveBeenCalled();
    expect(logged()).not.toContain("Marta");
  });

  it.each<[string, () => Promise<Response>]>([
    [
      "la red se cae",
      () => Promise.reject(new TypeError("fetch failed: Marta")),
    ],
    [
      "la base falla con texto propio",
      () =>
        Promise.resolve({
          data: null,
          error: {
            code: "XX000",
            message: "Marta",
            details: "Marta",
            hint: "Marta",
          },
        }),
    ],
    [
      "la respuesta no tiene la forma esperada",
      () => Promise.resolve({ data: { id: "Marta" }, error: null }),
    ],
  ])("%s: VT-E13 y el log sin datos", async (_label, respond) => {
    rpc.mockImplementation(respond);

    const result = await registerSale(LOCATION_ID, PAYLOAD);

    expect(!result.ok && result.error.code).toBe("VT-E13");
    expect(consoleError).toHaveBeenCalledOnce();
    expect(JSON.stringify(result)).not.toContain("Marta");
    expect(logged()).not.toContain("Marta");
    expect(logged()).not.toContain(CASH_ID);
  });
});
