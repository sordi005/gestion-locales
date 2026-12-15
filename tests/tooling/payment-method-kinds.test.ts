import { readdirSync, readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { PAYMENT_METHOD_KINDS } from "@/features/payments";

import { findPaymentMethodKinds } from "./payment-method-kinds";

// Spec payment-methods, "La base y el dominio coinciden": el CHECK de `kind` de
// las migraciones y PAYMENT_METHOD_KINDS (C-13) son la misma lista. Un tipo que
// esté en un solo lado haría fallar un cobro recién al guardarlo.

const MIGRATIONS = new URL("../../supabase/migrations/", import.meta.url);

const check = (kinds: string) =>
  `constraint payment_methods_kind_check\n    check (kind in (${kinds}))`;

describe("findPaymentMethodKinds", () => {
  it("lee los valores del CHECK, en orden", () => {
    expect(findPaymentMethodKinds(check("'cash', 'other'"))).toEqual([
      "cash",
      "other",
    ]);
  });

  it("detecta un valor alterado", () => {
    const altered = PAYMENT_METHOD_KINDS.map((kind) =>
      kind === "qr_wallet" ? "'qr'" : `'${kind}'`,
    ).join(", ");
    expect(findPaymentMethodKinds(check(altered))).not.toEqual([
      ...PAYMENT_METHOD_KINDS,
    ]);
  });

  it("si una migración posterior redefine el CHECK, vale la última", () => {
    const sql = `${check("'cash'")};\nalter table public.payment_methods add ${check("'cash', 'customer_account'")};`;
    expect(findPaymentMethodKinds(sql)).toEqual(["cash", "customer_account"]);
  });

  it("falla si no encuentra el CHECK, en vez de dar una lista vacía", () => {
    expect(() => findPaymentMethodKinds("select 1;")).toThrow(
      /payment_methods_kind_check/,
    );
  });
});

describe("supabase/migrations", () => {
  it("el CHECK de payment_methods.kind coincide con PAYMENT_METHOD_KINDS", () => {
    const sql = readdirSync(MIGRATIONS)
      .filter((name) => name.endsWith(".sql"))
      .sort()
      .map((name) => readFileSync(new URL(name, MIGRATIONS), "utf8"))
      .join("\n");
    expect(findPaymentMethodKinds(sql)).toEqual([...PAYMENT_METHOD_KINDS]);
  });
});
