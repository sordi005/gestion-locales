import { revalidatePath } from "next/cache";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { LocationContext, Role } from "@/features/tenancy";
import { requireLocationContext } from "@/features/tenancy/server";
import { createClient } from "@/shared/db/server";
import { domainError } from "@/shared/lib/result";

import {
  closeCashSession,
  createCashSupplier,
  openCashSession,
  registerCashMovement,
  voidCashMovement,
} from "../actions";
import { did, fakeClient, has } from "./fake-client";
import type { Query, Response } from "./fake-client";

// Las acciones de caja con Supabase simulado en el borde (C-22, D4, D7, D8, D9). Los
// permisos y las carreras de verdad están en los pgTAP y en las pruebas E2E.

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/shared/db/server");
vi.mock("@/features/tenancy/server", () => ({
  requireLocationContext: vi.fn(),
}));

const ORG = "00000000-0000-4000-a000-000000000001";
const LOCATION = "00000000-0000-4000-b000-000000000001";
const SESSION = "00000000-0000-4000-e300-000000000101";
const SUPPLIER = "00000000-0000-4000-e100-000000000001";
const MOVEMENT = "01a1660e-ac00-7000-8000-000000000000";

const OK = (data: unknown = null): Response => ({ data, error: null });
const FAIL = (
  code: string,
  hint: string | null = null,
  message = "",
  details = "",
): Response => ({ data: null, error: { code, hint, message, details } });
const CLOSED = FAIL("55000", "CJ-E04");
const RLS = FAIL("42501");
const TIMEOUT = FAIL("57014");

let queries: Query[];
let consoleError: ReturnType<typeof vi.spyOn>;

/** Contesta por operación (`insert cash_movements`, `rpc:…`), en orden si es una lista. */
function givenDatabase(answers: Record<string, Response | Response[]>) {
  const fake = fakeClient((query) => {
    const verb = did(query, "insert")
      ? "insert "
      : did(query, "update")
        ? "update "
        : "";
    const key = `${verb}${query.target}`;
    const answer = answers[key];
    const next = Array.isArray(answer) ? answer.shift() : answer;
    if (next === undefined) throw new Error(`Consulta inesperada: ${key}`);
    return next;
  });
  queries = fake.queries;
  vi.mocked(createClient).mockResolvedValue(fake.client);
}

function givenContext(role: Role = "employee", writable = true) {
  vi.mocked(requireLocationContext).mockResolvedValue({
    user: { id: "u-ana" },
    organization: { id: ORG, writable },
    location: { id: LOCATION },
    role,
  } as LocationContext);
}

const written = (method: "insert" | "update") =>
  queries.flatMap((q) =>
    q.steps.filter(([m]) => m === method).map(([, payload]) => payload),
  );
const logged = () => JSON.stringify(consoleError.mock.calls);

beforeEach(() => {
  vi.clearAllMocks();
  queries = [];
  givenContext();
  givenDatabase({});
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("openCashSession", () => {
  const REGISTER = { cash_registers: OK({ id: "r1" }) };
  const open = (openingFloatCents: unknown = 2_000_000) =>
    openCashSession(LOCATION, { openingFloatCents } as never);
  const openSession = (over: object = {}) =>
    OK({
      id: SESSION,
      opened_at: "2026-12-28T11:10:00Z",
      opened_by: "u-beto",
      opening_float: 20000,
      opening_difference: null,
      ...over,
    });

  it("abre la caja que resuelve el servidor, con el monto exacto", async () => {
    givenDatabase({
      ...REGISTER,
      "rpc:open_cash_session": OK({ id: SESSION }),
    });

    expect(await open(1_999_929)).toEqual({
      ok: true,
      value: { status: "opened" },
    });
    expect(
      has(queries.at(-1)!, "args", {
        p_register_id: "r1",
        p_opening_float: "19999.29",
      }),
    ).toBe(true);
    expect(revalidatePath).toHaveBeenCalledWith(`/l/${LOCATION}/caja`);
  });

  it.each([-1, 0.5, "2000", null, undefined])(
    "monto %j → CJ-E03 sin tocar la base",
    async (amount) => {
      expect(
        await openCashSession(LOCATION, { openingFloatCents: amount } as never),
      ).toMatchObject({
        ok: false,
        error: { code: "CJ-E03" },
      });
      expect(queries).toHaveLength(0);
    },
  );

  it("otra persona la abrió antes: es un éxito que dice quién y con cuánto", async () => {
    givenDatabase({
      ...REGISTER,
      "rpc:open_cash_session": FAIL("55000", "CJ-E01", "", SESSION),
      cash_sessions: openSession(),
      "rpc:cash_session_is_forgotten": OK(false),
      profiles: OK([{ id: "u-beto", full_name: "Beto" }]),
    });

    expect(await open(1_900_000)).toEqual({
      ok: true,
      value: {
        status: "already_open",
        openedByName: "Beto",
        openingFloatCents: 2_000_000,
        forgotten: false,
      },
    });
    expect(revalidatePath).toHaveBeenCalled();
  });

  it.each([
    ["misma persona y mismo monto: era un reintento", {}, false, "opened"],
    [
      "mismo monto, otra persona",
      { opened_by: "u-beto" },
      false,
      "already_open",
    ],
    ["misma persona, otro monto", { opening_float: 1 }, false, "already_open"],
    ["olvidada, aunque sea de la misma persona", {}, true, "already_open"],
  ])("%s", async (_label, over, forgotten, status) => {
    givenDatabase({
      ...REGISTER,
      "rpc:open_cash_session": FAIL("55000", forgotten ? "CJ-E02" : "CJ-E01"),
      cash_sessions: openSession({ opened_by: "u-ana", ...over }),
      "rpc:cash_session_is_forgotten": OK(forgotten),
      profiles: OK([]),
    });
    expect(await open()).toMatchObject({ ok: true, value: { status } });
  });

  it("si la que estaba abierta se cerró en el medio, no sabe: CJ-E10", async () => {
    givenDatabase({
      ...REGISTER,
      "rpc:open_cash_session": FAIL("55000", "CJ-E01"),
      cash_sessions: OK(null),
    });
    expect(await open()).toMatchObject({ error: { code: "CJ-E10" } });
  });

  it.each([
    ["monto rechazado por la base", FAIL("22023", "CJ-E03"), "CJ-E03"],
    ["sin permiso", RLS, "CJ-E07"],
    ["corte", TIMEOUT, "CJ-E10"],
  ])("%s", async (_label, response, code) => {
    givenDatabase({ ...REGISTER, "rpc:open_cash_session": response });
    expect(await open()).toMatchObject({ ok: false, error: { code } });
  });

  it("sin caja activa no abre nada", async () => {
    givenDatabase({ cash_registers: OK(null) });
    expect(await open()).toMatchObject({ error: { code: "CJ-E07" } });
  });
});

describe("registerCashMovement", () => {
  const EXPENSE = {
    id: MOVEMENT,
    sessionId: SESSION,
    type: "expense" as const,
    amountCents: 500_000,
    description: " Pan  dulce ",
    supplierId: null,
  };
  const SAVED = {
    cash_session_id: SESSION,
    type: "expense",
    amount: 5000,
    description: "Pan dulce",
    supplier_id: null,
  };
  const register = (over: object = {}) =>
    registerCashMovement(LOCATION, { ...EXPENSE, ...over });
  const SUCCESS = { ok: true, value: { id: MOVEMENT } };

  it("inserta con el id del celular y el comercio del contexto", async () => {
    givenDatabase({ cash_movements: OK(null), "insert cash_movements": OK() });

    expect(await register()).toEqual(SUCCESS);
    expect(written("insert")).toEqual([
      {
        id: MOVEMENT,
        organization_id: ORG,
        location_id: LOCATION,
        cash_session_id: SESSION,
        type: "expense",
        amount: "5000.00",
        description: "Pan dulce",
        supplier_id: null,
      },
    ]);
    expect(revalidatePath).toHaveBeenCalledWith(`/l/${LOCATION}/caja`);
  });

  it("si ya estaba guardado con los mismos datos, es un éxito y no inserta", async () => {
    givenDatabase({ cash_movements: OK(SAVED) });
    expect(await register()).toEqual(SUCCESS);
    expect(written("insert")).toEqual([]);
  });

  it("mismo id con otro monto → CJ-E06, sin insertar", async () => {
    givenDatabase({ cash_movements: OK(SAVED) });
    expect(await register({ amountCents: 600_000 })).toMatchObject({
      error: { code: "CJ-E06" },
    });
    expect(written("insert")).toEqual([]);
  });

  it.each([
    ["la caja se cerró justo después de guardarlo", CLOSED],
    ["chocó la clave: dos envíos a la vez", FAIL("23505")],
    ["se cortó la respuesta de la base", TIMEOUT],
  ])("%s: lo busca de nuevo y es un éxito", async (_label, rejection) => {
    givenDatabase({
      cash_movements: [OK(null), OK(SAVED)],
      "insert cash_movements": rejection,
    });
    expect(await register()).toEqual(SUCCESS);
  });

  it("rechazado y sin rastro: contesta el motivo", async () => {
    for (const [rejection, code] of [
      [CLOSED, "CJ-E04"],
      [RLS, "CJ-E07"],
      [TIMEOUT, "CJ-E10"],
    ] as const) {
      givenDatabase({
        cash_movements: [OK(null), OK(null)],
        "insert cash_movements": rejection,
      });
      expect(await register()).toMatchObject({ ok: false, error: { code } });
    }
  });

  it("con la caja cerrada refresca la pantalla", async () => {
    givenDatabase({
      cash_movements: [OK(null), OK(null)],
      "insert cash_movements": CLOSED,
    });
    await register();
    expect(revalidatePath).toHaveBeenCalledWith(`/l/${LOCATION}/caja`);
  });

  it("si no puede volver a buscarlo, no afirma que falló: CJ-E10", async () => {
    givenDatabase({
      cash_movements: [OK(null), TIMEOUT],
      "insert cash_movements": CLOSED,
    });
    expect(await register()).toMatchObject({ error: { code: "CJ-E10" } });
  });

  it.each([
    ["type", { type: "refund" }],
    ["description", { description: "  " }],
    ["amount", { amountCents: 0 }],
    ["supplier", { type: "supplier_payment" }],
  ])("marca el campo %s sin tocar la base", async (field, over) => {
    expect(await register(over)).toMatchObject({
      error: { code: "CJ-E06", details: { field } },
    });
    expect(queries).toHaveLength(0);
  });
});

describe("voidCashMovement", () => {
  const voidIt = (reason = "Cargado dos veces") =>
    voidCashMovement(LOCATION, { movementId: MOVEMENT, reason });
  const reread = (status: string, session: string) =>
    OK({ status, cash_sessions: { status: session } });

  beforeEach(() => givenContext("manager"));

  it("anula una sola vez, en este local, y pide la fila de vuelta", async () => {
    givenDatabase({ "update cash_movements": OK([{ id: MOVEMENT }]) });

    expect(await voidIt("  Cargado  dos veces")).toEqual({
      ok: true,
      value: { id: MOVEMENT },
    });
    expect(written("update")).toEqual([
      { status: "voided", void_reason: "Cargado dos veces" },
    ]);
    const [update] = queries;
    expect(has(update!, "eq", "id", MOVEMENT)).toBe(true);
    expect(has(update!, "eq", "location_id", LOCATION)).toBe(true);
    expect(has(update!, "eq", "status", "registered")).toBe(true);
    // Las devoluciones se anulan con su venta, no acá.
    expect(has(update!, "neq", "type", "refund")).toBe(true);
    expect(has(update!, "select", "id")).toBe(true);
    expect(revalidatePath).toHaveBeenCalled();
  });

  it.each([
    ["ya estaba anulado: era un reintento", reread("voided", "open"), null],
    ["ya anulado y con la caja cerrada", reread("voided", "closed"), null],
    ["la caja se cerró", reread("registered", "closed"), "CJ-E04"],
    ["no hay permiso", reread("registered", "open"), "CJ-E07"],
    ["no existe en este local", OK(null), "CJ-E07"],
    ["no se pudo averiguar", TIMEOUT, "CJ-E10"],
  ])("0 filas: %s", async (_label, answer, code) => {
    givenDatabase({ "update cash_movements": OK([]), cash_movements: answer });
    const result = await voidIt();
    expect(result.ok ? null : result.error.code).toBe(code);
  });

  it("un error de la base se traduce", async () => {
    givenDatabase({ "update cash_movements": CLOSED });
    expect(await voidIt()).toMatchObject({ error: { code: "CJ-E04" } });
    givenDatabase({ "update cash_movements": TIMEOUT });
    expect(await voidIt()).toMatchObject({ error: { code: "CJ-E10" } });
  });

  it("sin motivo no toca la base", async () => {
    expect(await voidIt("  ")).toMatchObject({
      error: { code: "CJ-E06", details: { field: "reason" } },
    });
    expect(queries).toHaveLength(0);
  });

  it("el employee recibe CJ-E07 sin tocar la base (P1)", async () => {
    givenContext("employee");
    expect(await voidIt()).toMatchObject({ error: { code: "CJ-E07" } });
    expect(queries).toHaveLength(0);
  });
});

describe("createCashSupplier", () => {
  const ROW = { id: SUPPLIER, name: "Distribuidora Sur" };
  const create = (name = " Distribuidora  Sur ") =>
    createCashSupplier(LOCATION, { name });

  it("lo crea en el comercio del contexto y devuelve solo id y nombre", async () => {
    givenDatabase({ "insert suppliers": OK({ ...ROW, phone: "261-555" }) });

    expect(await create()).toEqual({ ok: true, value: ROW });
    expect(written("insert")).toEqual([
      { organization_id: ORG, name: "Distribuidora Sur" },
    ]);
  });

  it("si otro lo agregó recién, devuelve ese", async () => {
    givenDatabase({
      "insert suppliers": FAIL("23505"),
      suppliers: OK([{ id: "x", name: "Distribuidora Surtida" }, ROW]),
    });
    expect(await create("distribuidora sur")).toEqual({ ok: true, value: ROW });
    expect(
      has(queries.at(-1)!, "eq", "organization_id", ORG) &&
        has(queries.at(-1)!, "ilike", "name", "distribuidora sur"),
    ).toBe(true);
  });

  it("escapa los comodines al buscar por nombre", async () => {
    givenDatabase({
      "insert suppliers": FAIL("23505"),
      suppliers: OK([{ id: SUPPLIER, name: "50%_off" }]),
    });
    expect(await create("50%_off")).toMatchObject({ ok: true });
    expect(has(queries.at(-1)!, "ilike", "name", "50\\%\\_off")).toBe(true);
  });

  it.each([
    ["sin permiso", { "insert suppliers": RLS }, "CJ-E07"],
    ["corte", { "insert suppliers": TIMEOUT }, "CJ-E10"],
    [
      "repetido que no aparece",
      { "insert suppliers": FAIL("23505"), suppliers: OK([]) },
      "CJ-E10",
    ],
  ])("%s", async (_label, answers, code) => {
    givenDatabase(answers);
    expect(await create()).toMatchObject({ ok: false, error: { code } });
  });

  it("nombre vacío: CJ-E06 en el campo", async () => {
    expect(await create(" ")).toMatchObject({
      error: { code: "CJ-E06", details: { field: "name" } },
    });
  });
});

describe("lo que vale para las cuatro acciones", () => {
  const PERSONAL = "Pago de fiado de Juan";
  const ALL = [
    [
      "openCashSession",
      () => openCashSession(LOCATION, { openingFloatCents: 777_731 }),
    ],
    [
      "registerCashMovement",
      () =>
        registerCashMovement(LOCATION, {
          id: MOVEMENT,
          sessionId: SESSION,
          type: "deposit",
          amountCents: 777_731,
          description: PERSONAL,
          supplierId: null,
        }),
    ],
    [
      "voidCashMovement",
      () =>
        voidCashMovement(LOCATION, { movementId: MOVEMENT, reason: PERSONAL }),
    ],
    [
      "createCashSupplier",
      () => createCashSupplier(LOCATION, { name: PERSONAL }),
    ],
  ] as const;

  it.each(ALL)("%s: suspendido → CJ-E07 sin tocar la base", async (_n, act) => {
    givenContext("owner", false);
    expect(await act()).toMatchObject({ ok: false, error: { code: "CJ-E07" } });
    expect(createClient).not.toHaveBeenCalled();
  });

  it.each(ALL)(
    "%s: la guarda corre primero y su rechazo sale",
    async (_n, act) => {
      vi.mocked(requireLocationContext).mockRejectedValue(
        new Error("NOT_FOUND"),
      );
      await expect(act()).rejects.toThrow("NOT_FOUND");
      expect(createClient).not.toHaveBeenCalled();
    },
  );

  it.each(ALL)(
    "%s: un corte es CJ-E10 y el log no lleva datos",
    async (_n, act) => {
      givenContext("owner");
      vi.mocked(createClient).mockRejectedValue(
        new Error(`fetch failed: ${PERSONAL} 7777.31`),
      );
      expect(await act()).toMatchObject({
        ok: false,
        error: { code: "CJ-E10" },
      });
      expect(consoleError).toHaveBeenCalledOnce();
      expect(logged()).not.toMatch(/Juan|7777|777731/);
    },
  );
});

describe("closeCashSession", () => {
  const CLOSE = {
    sessionId: SESSION,
    countedCents: 1_270_000,
    countDetail: null,
    declaredByMethod: {},
    note: null,
  };
  const close = (over: object = {}) =>
    closeCashSession(LOCATION, { ...CLOSE, ...over });
  const RPC = "rpc:close_cash_session";
  // La fila entera que devuelve la base, con números que no están en otro lado.
  const ROW = {
    id: SESSION,
    expected_cash: 17531.17,
    cash_difference: -4831.17,
    closing_snapshot: { breakdown: { expected_cash: 17531.17 } },
  };
  const session = (over: object = {}) =>
    OK({ status: "open", closed_by: null, counted_cash: null, ...over });
  const closedBy = (id: string, counted_cash: number | null = 12700) =>
    session({ status: "closed", closed_by: id, counted_cash });
  const BETO = { profiles: OK([{ id: "u-beto", full_name: "Beto" }]) };

  it("cierra y devuelve solo el estado y el id: ningún número del cierre", async () => {
    givenDatabase({ cash_sessions: session(), [RPC]: OK(ROW) });

    const result = await close({
      note: "  Vuelto  mal dado ",
      declaredByMethod: { [SUPPLIER]: 0 },
    });

    expect(result).toStrictEqual({
      ok: true,
      value: { status: "closed", sessionId: SESSION },
    });
    expect(
      has(queries.at(-1)!, "args", {
        p_session_id: SESSION,
        p_counted_cash: "12700.00",
        p_declared_by_method: { [SUPPLIER]: 0 },
        p_note: "Vuelto mal dado",
      }),
    ).toBe(true);
    expect(revalidatePath).toHaveBeenCalledWith(`/l/${LOCATION}/caja`);
  });

  it("comprueba que la caja sea de ese local ANTES de cerrar", async () => {
    givenDatabase({ cash_sessions: OK(null) });
    expect(await close()).toMatchObject({ error: { code: "CJ-E07" } });
    expect(queries).toHaveLength(1);
    expect(has(queries[0]!, "eq", "id", SESSION)).toBe(true);
    expect(has(queries[0]!, "eq", "location_id", LOCATION)).toBe(true);
  });

  it("suspendida: CJ-E07 sin tocar la base", async () => {
    givenContext("owner", false);
    expect(await close()).toMatchObject({ error: { code: "CJ-E07" } });
    expect(queries).toHaveLength(0);
  });

  it.each([
    ["contado negativo", { countedCents: -1 }, "countedCents"],
    [
      "detalle que no suma",
      { countDetail: { denominations: [], looseCents: 1 } },
      "countDetail",
    ],
    [
      "declarado negativo",
      { declaredByMethod: { [SUPPLIER]: -1 } },
      "declaredByMethod",
    ],
    ["nota de 201", { note: "x".repeat(201) }, "note"],
  ])("%s → CJ-E09 sin llamar a la base", async (_label, over, field) => {
    expect(await close(over)).toMatchObject({
      ok: false,
      error: { code: "CJ-E09", details: { field } },
    });
    expect(queries).toHaveLength(0);
  });

  it("CJ-E05: sin montos ni signo, y la caja no se refresca", async () => {
    givenDatabase({
      cash_sessions: session(),
      [RPC]: FAIL("22023", "CJ-E05", "Faltan 4831.17", "17531.17"),
    });
    const result = await close();
    expect(result).toStrictEqual({ ok: false, error: domainError("CJ-E05") });
    expect(revalidatePath).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
  });

  it.each([
    [FAIL("22023", "CJ-E09"), "CJ-E09"],
    [RLS, "CJ-E07"],
    [FAIL("P0002"), "CJ-E07"],
    [TIMEOUT, "CJ-E10"],
  ])("%j → %s", async (answer, code) => {
    givenDatabase({ cash_sessions: session(), [RPC]: answer });
    expect(await close()).toMatchObject({ ok: false, error: { code } });
  });

  describe("la caja ya estaba cerrada (CJ-E04)", () => {
    const given = (after: Response) =>
      givenDatabase({
        cash_sessions: [session(), after],
        [RPC]: CLOSED,
        ...BETO,
      });

    it("la misma persona con lo mismo contado: era un reintento", async () => {
      given(closedBy("u-ana"));
      expect(await close()).toStrictEqual({
        ok: true,
        value: { status: "closed", sessionId: SESSION },
      });
      expect(revalidatePath).toHaveBeenCalled();
    });

    it("la misma persona con otro conteo: no se guardó", async () => {
      given(closedBy("u-ana", 13000));
      expect(await close()).toStrictEqual({
        ok: true,
        value: {
          status: "already_closed",
          sessionId: SESSION,
          closedByYou: true,
          closedByName: null,
          canSeeSummary: true,
        },
      });
    });

    it.each([
      ["employee", false],
      ["manager", true],
    ] as const)(
      "otra persona, aun con lo mismo contado: dice quién (%s)",
      async (role, canSeeSummary) => {
        givenContext(role);
        given(closedBy("u-beto"));
        expect(await close()).toStrictEqual({
          ok: true,
          value: {
            status: "already_closed",
            sessionId: SESSION,
            closedByYou: false,
            closedByName: "Beto",
            canSeeSummary,
          },
        });
        expect(revalidatePath).toHaveBeenCalled();
      },
    );

    it("un cierre forzado propio no es el reintento de este conteo", async () => {
      given(closedBy("u-ana", null));
      expect(await close({ countedCents: 0 })).toMatchObject({
        value: { status: "already_closed" },
      });
    });

    it("si no se puede saber quién la cerró, CJ-E10", async () => {
      given(TIMEOUT);
      expect(await close()).toMatchObject({ error: { code: "CJ-E10" } });
    });
  });

  it("el log no lleva montos, notas ni nombres", async () => {
    givenDatabase({
      cash_sessions: session(),
      [RPC]: FAIL("XX000", null, "contado 12700 de Beto", "Vuelto mal dado"),
    });
    await close({ note: "Vuelto mal dado" });
    expect(consoleError).toHaveBeenCalledOnce();
    expect(logged()).toContain("closeCashSession");
    expect(logged()).not.toMatch(/12700|1270000|Vuelto|Beto/);
  });
});
