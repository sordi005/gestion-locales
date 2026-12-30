import { describe, expect, it } from "vitest";

import { DOMAIN_ERROR_CODES, domainError, err, ok } from "@/shared/lib/result";
import type { DomainErrorCode } from "@/shared/lib/result";

import type { RegisteredSale } from "../register-sale-result";
import { answerOutcome } from "../submission";

// Spec pos-sale-submission; design D5 de C-20: un caso por fila de la tabla.

const sale: RegisteredSale = {
  id: "01a1660e-ac00-7000-8000-000000000000",
  saleNumber: 123,
  status: "completed",
  soldAt: "2026-12-29T15:00:00+00:00",
  totalCents: 350_000,
  changeCents: 150_000,
  alreadyRegistered: false,
};

describe("answerOutcome", () => {
  it.each(["completed", "voided"] as const)("registrada (%s)", (status) => {
    const answered = { ...sale, status };
    expect(answerOutcome(ok(answered))).toEqual({
      kind: "registered",
      sale: answered,
    });
  });

  it("corte de red o tope de tiempo: no se sabe", () => {
    expect(answerOutcome("no_answer")).toEqual({ kind: "unknown" });
  });

  it.each<[DomainErrorCode, string]>([
    ["VT-E13", "unknown"],
    ["VT-E01", "cash_closed"],
    ["VT-E06", "cash_closed"],
    ["VT-E12", "already_registered"],
    ["PA-E01", "fix_payments"],
    ["PA-E02", "fix_payments"],
    ["PA-E03", "fix_payments"],
    ["PA-E04", "fix_payments"],
    ["PA-E05", "fix_payments"],
    ["PA-E06", "fix_payments"],
    ["PA-E07", "fix_payments"],
    ["VT-E02", "fix_cart"],
    ["VT-E03", "fix_cart"],
    ["VT-E04", "fix_cart"],
    ["VT-E05", "fix_cart"],
    ["VT-E07", "fix_cart"],
    ["VT-E14", "not_allowed"],
  ])("%s: %s", (code, kind) => {
    expect(answerOutcome(err(domainError(code))).kind).toBe(kind);
  });

  it("un código que esta acción no devuelve nunca se toma como un rechazo", () => {
    const foreign = DOMAIN_ERROR_CODES.filter(
      (code) => /^CJ-/.test(code) || /^VT-E(08|09|10|11)$/.test(code),
    );
    expect(foreign).toHaveLength(14);
    for (const code of foreign) {
      expect(answerOutcome(err(domainError(code)))).toEqual({
        kind: "unknown",
      });
    }
  });

  it("los rechazos conservan el error con sus detalles", () => {
    const error = domainError("VT-E05", { line_no: 2 });
    expect(answerOutcome(err(error))).toEqual({ kind: "fix_cart", error });
  });
});
