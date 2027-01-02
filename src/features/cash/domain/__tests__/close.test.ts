import { describe, expect, it } from "vitest";

import { MAX_CENTS } from "@/shared/lib/money";
import { DOMAIN_ERROR_MESSAGES } from "@/shared/lib/result";

import { mapCashError } from "../cash-errors";
import {
  BILL_VALUES_CENTS,
  EMPTY_COUNT_DRAFT,
  canSeeCloseSummary,
  closeResultText,
  closeSessionArgs,
  countOf,
} from "../close";
import type { CountDraft } from "../close";
import { closeCashSessionSchema } from "../schemas";

// Reglas puras del cierre (C-23, D2, D4, D8). La que decide es la base (pgTAP 081).

const SESSION = "00000000-0000-4000-e300-000000000101";
const METHOD = "00000000-0000-4000-c000-000000000001";
const plain = (text: string) => text.replaceAll("\u00a0", " ");

const bills = (
  quantities: Record<number, string>,
  looseCents: number | null = null,
): CountDraft => ({
  ...EMPTY_COUNT_DRAFT,
  mode: "bills",
  quantities,
  looseCents,
});

describe("countOf: lo contado", () => {
  it("ofrece los billetes de $ 20.000 a $ 100", () => {
    expect(BILL_VALUES_CENTS.map((cents) => cents / 100)).toEqual([
      20_000, 10_000, 2_000, 1_000, 500, 200, 100,
    ]);
  });

  it("por billetes suma y arma el detalle solo con los que hay", () => {
    expect(
      countOf(
        bills({ 2_000_000: "0", 1_000_000: "1", 200_000: " 1 " }, 70_000),
      ),
    ).toEqual({
      ok: true,
      value: {
        countedCents: 1_270_000,
        countDetail: {
          denominations: [
            { valueCents: 1_000_000, quantity: 1 },
            { valueCents: 200_000, quantity: 1 },
          ],
          looseCents: 70_000,
        },
      },
    });
  });

  it("con el total no hay detalle, aunque hubiera billetes cargados", () => {
    expect(
      countOf({ ...bills({ 1_000_000: "3" }), mode: "total", totalCents: 5 }),
    ).toEqual({ ok: true, value: { countedCents: 5, countDetail: null } });
  });

  it.each([
    ["el total en $ 0", { ...EMPTY_COUNT_DRAFT, totalCents: 0 }],
    ["un 0 en un billete", bills({ 1_000_000: "0" })],
    ["$ 0 sueltos", bills({}, 0)],
  ])("%s vale: es un cajón vacío", (_label, draft) => {
    expect(countOf(draft)).toMatchObject({
      ok: true,
      value: { countedCents: 0 },
    });
  });

  it.each([
    ["el total sin escribir", EMPTY_COUNT_DRAFT, "empty"],
    ["ningún billete", bills({ 1_000_000: " " }), "empty"],
    ["una cantidad negativa", bills({ 1_000_000: "-1" }), "invalid_quantity"],
    ["una fracción", bills({ 1_000_000: "1,5" }), "invalid_quantity"],
    ["letras", bills({ 1_000_000: "dos" }), "invalid_quantity"],
    ["diez cifras", bills({ 10_000: "1000000000" }), "invalid_quantity"],
    ["más de lo que entra", bills({ 2_000_000: "999999999" }), "out_of_range"],
  ] as const)("%s → error", (_label, draft, error) => {
    expect(countOf(draft)).toEqual({ ok: false, error });
  });
});

describe("closeCashSessionSchema", () => {
  const INPUT = {
    sessionId: SESSION,
    countedCents: 1_270_000,
    countDetail: null,
    declaredByMethod: {},
    note: null,
  };
  const parse = (over: object) =>
    closeCashSessionSchema.safeParse({ ...INPUT, ...over });
  const detail = (quantity: unknown, looseCents?: unknown) => ({
    denominations: [{ valueCents: 1_000_000, quantity }],
    ...(looseCents !== undefined && { looseCents }),
  });

  it.each([
    ["lo mínimo", {}],
    ["$ 0", { countedCents: 0 }],
    ["el máximo", { countedCents: MAX_CENTS }],
    ["un detalle que suma", { countDetail: detail(1, 270_000) }],
    ["un medio declarado en $ 0", { declaredByMethod: { [METHOD]: 0 } }],
    ["una nota de 200", { note: "x".repeat(200) }],
  ])("acepta %s", (_label, over) => {
    expect(parse(over).success).toBe(true);
  });

  it.each([
    ["un contado negativo", { countedCents: -1 }],
    ["fracciones de centavo", { countedCents: 0.5 }],
    ["un contado de texto", { countedCents: "100" }],
    ["sin contado", { countedCents: null }],
    ["fuera de rango", { countedCents: MAX_CENTS + 1 }],
    ["un detalle que no suma", { countDetail: detail(1, 1) }],
    ["una cantidad negativa", { countDetail: detail(-1, 2_270_000) }],
    ["una cantidad con decimales", { countDetail: detail(0.27, 1_000_000) }],
    ["un suelto negativo", { countDetail: detail(2, -730_000) }],
    ["un declarado negativo", { declaredByMethod: { [METHOD]: -1 } }],
    ["un declarado vacío", { declaredByMethod: { [METHOD]: null } }],
    ["un medio que no es un id", { declaredByMethod: { efectivo: 1 } }],
    ["una nota de 201", { note: "x".repeat(201) }],
    ["una sesión que no es un id", { sessionId: "1" }],
  ])("rechaza %s", (_label, over) => {
    expect(parse(over).success).toBe(false);
  });

  it("normaliza la nota como la base; en blanco es sin nota", () => {
    expect(parse({ note: "  Vuelto   mal dado " }).data?.note).toBe(
      "Vuelto mal dado",
    );
    expect(parse({ note: " \u200b " }).data?.note).toBeNull();
  });
});

describe("closeSessionArgs: centavos → la base", () => {
  it("omite lo que no se cargó", () => {
    expect(
      closeSessionArgs({
        sessionId: SESSION,
        countedCents: 1_270_000,
        countDetail: null,
        declaredByMethod: {},
        note: null,
      }),
    ).toEqual({ p_session_id: SESSION, p_counted_cash: "12700.00" });
  });

  // La base lee el JSON como numeric: lo que importa es el texto que viaja.
  it("exacto al centavo en el borde de numeric(14,2)", () => {
    const args = closeSessionArgs({
      sessionId: SESSION,
      countedCents: MAX_CENTS,
      countDetail: {
        denominations: [{ valueCents: 10_000, quantity: 1 }],
        looseCents: MAX_CENTS - 10_000,
      },
      declaredByMethod: { [METHOD]: MAX_CENTS, otro: 29 },
      note: "Vuelto mal dado",
    });
    expect(JSON.stringify(args)).toBe(
      `{"p_session_id":"${SESSION}","p_counted_cash":"999999999999.99",` +
        `"p_count_detail":{"denominations":[{"value":100,"quantity":1}],"loose":999999999899.99},` +
        `"p_declared_by_method":{"${METHOD}":999999999999.99,"otro":0.29},` +
        `"p_note":"Vuelto mal dado"}`,
    );
  });
});

describe("el resumen", () => {
  it.each([
    ["owner", "otro", true],
    ["manager", "otro", true],
    ["employee", "otro", false],
    ["employee", "yo", true],
    ["employee", null, false],
  ] as const)("%s, cerrada por %s → %s", (role, closedBy, visible) => {
    expect(canSeeCloseSummary({ role, userId: "yo", closedBy })).toBe(visible);
  });

  it.each([
    [-30_000, "Faltan $ 300,00"],
    [30_000, "Sobran $ 300,00"],
    [0, "La caja cerró justa"],
  ])("%i centavos → %s", (cents, text) => {
    expect(plain(closeResultText(cents))).toBe(text);
  });
});

describe("errores del cierre", () => {
  it("CJ-E05 llega sin montos ni signo, aunque la base los agregara", () => {
    const error = mapCashError({
      code: "22023",
      hint: "CJ-E05",
      message: "Faltan 300",
      details: "expected 13000",
    });
    expect(error).toEqual({
      code: "CJ-E05",
      message: DOMAIN_ERROR_MESSAGES["CJ-E05"],
    });
    expect(error.message).not.toMatch(/\d|\$|falta|sobra|esperado/i);
  });

  it.each([
    [{ code: "22023", hint: "CJ-E09" }, "CJ-E09"],
    [{ code: "55000", hint: "CJ-E04" }, "CJ-E04"],
    [{ code: "42501" }, "CJ-E07"],
    [{ code: "P0002" }, "CJ-E07"],
    [{ code: "57014" }, "CJ-E10"],
    [new TypeError("fetch failed"), "CJ-E10"],
  ])("%j → %s", (error, code) => {
    expect(mapCashError(error).code).toBe(code);
  });
});
