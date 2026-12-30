import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { CloseSummary as Summary } from "../../close-queries";
import { CloseSummary } from "../close-summary";

// El resumen del turno (C-23, D8, D9), con el ejemplo de 13 §6.2.

const SUMMARY: Summary = {
  sessionId: "s1",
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
    denominations: [{ valueCents: 1_000_000, quantity: 1 }],
    looseCents: 270_000,
  },
  sales: {
    completedCount: 4,
    completedCents: 1_970_000,
    voidedCount: 1,
    voidedCents: 180_000,
  },
  methods: [
    {
      id: "cash",
      name: "Efectivo",
      systemCents: 750_000,
      declaredCents: null,
      differenceCents: null,
    },
    {
      id: "tr",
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
      voidedByName: "Ana",
    },
  ],
};
const show = (over: Partial<Summary> = {}) =>
  render(
    <CloseSummary
      summary={{ ...SUMMARY, ...over }}
      locationName="Local Centro"
      actions={<button>Cerrar sesión</button>}
    />,
  );
const text = () => (document.body.textContent ?? "").replaceAll("\u00a0", " ");

describe("CloseSummary", () => {
  it("primero el resultado, con el foco; después la cuenta completa", () => {
    show();
    const result = screen.getByRole("heading", { level: 1 });
    expect(result.textContent?.replaceAll("\u00a0", " ")).toBe(
      "Faltan $ 300,00",
    );
    expect(result).toHaveFocus();
    for (const expected of [
      "Debería haber$ 13.000,00",
      "Contado$ 12.700,00",
      "Vuelto mal dado",
      "Beto",
      "Ana",
      "Efectivo$ 7.500,00",
      "Transferencia$ 6.000,00",
      "4 ventas por $ 19.700,00",
      "1 anulada por $ 1.800,00",
      "1 × $ 10.000",
    ]) {
      expect(text()).toContain(expected);
    }
  });

  it("lo declarado muestra su diferencia", () => {
    show();
    expect(text()).toMatch(/\$ 5\.000,00.*-\$ 1\.000,00/);
  });

  it("un anulado queda tachado, con quién y por qué", () => {
    show();
    const list = within(screen.getByRole("list", { name: "Movimientos" }));
    expect(list.getByText("−$ 1.500,00").closest("del")).not.toBeNull();
    expect(list.getByText(/Dos veces/)).toHaveTextContent("Ana");
    expect(list.queryByRole("button")).toBeNull();
  });

  it.each([
    [30_000, "Sobran $ 300,00"],
    [0, "La caja cerró justa"],
  ])("con %i dice %s", (differenceCents, result) => {
    show({ differenceCents, note: null });
    expect(text()).toContain(result);
    expect(text()).not.toMatch(/nota/i);
  });

  it("sin detalle, movimientos, cobros ni anuladas no inventa nada", () => {
    show({
      countDetail: null,
      movements: [],
      methods: [],
      sales: {
        completedCount: 1,
        completedCents: 100,
        voidedCount: 0,
        voidedCents: 0,
      },
    });
    expect(text()).toContain("1 venta por $ 1,00");
    expect(text()).not.toMatch(/anulada/);
    expect(text()).toContain("No hubo movimientos");
    expect(text()).not.toMatch(/Billetes contados/);
  });

  it("un cajón vacío contado por billetes no deja una sección vacía", () => {
    show({ countDetail: { denominations: [] } });
    expect(text()).not.toMatch(/Billetes contados/);
  });

  it("explica un esperado negativo, y solo si es negativo", () => {
    const { unmount } = show({
      breakdown: { ...SUMMARY.breakdown, expectedCashCents: -50_000 },
      countedCents: 0,
      differenceCents: 50_000,
    });
    expect(text()).toContain("Sobran $ 500,00");
    expect(text()).toMatch(/menos de \$ 0/);
    unmount();
    show({ breakdown: { ...SUMMARY.breakdown, expectedCashCents: 0 } });
    expect(text()).not.toMatch(/menos de \$ 0/);
  });

  it("imprime con el navegador; los botones no salen y la cuenta va desplegada", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    show();
    await userEvent.click(screen.getByRole("button", { name: "Imprimir" }));
    expect(print).toHaveBeenCalledOnce();

    for (const name of ["Imprimir", "Cerrar sesión"]) {
      expect(
        screen.getByRole("button", { name }).closest(".print\\:hidden"),
      ).not.toBeNull();
    }
    expect(
      document.querySelector("details")!.closest(".print\\:hidden"),
    ).not.toBeNull();
    const printed = [...document.querySelectorAll(".print\\:block")]
      .map((el) => el.textContent)
      .join(" ");
    expect(printed).toContain("Retiros");
    // En el papel no están el encabezado ni "hoy".
    expect(printed).toContain("Local Centro");
    expect(printed).toContain("28/12/2026 14:05");
  });
});
