import { formatArs } from "@/shared/lib/money";
import type { Cents } from "@/shared/lib/money";

import type { CashBreakdown } from "../domain/cash";

type AmountRow = {
  readonly key: string;
  readonly label: string;
  readonly amount: string;
  readonly strong?: boolean;
};

/** Una lista de conceptos con su monto a la derecha. */
export function Amounts({ rows }: { readonly rows: readonly AmountRow[] }) {
  return (
    <dl className="flex flex-col gap-2">
      {rows.map((row) => (
        <div
          key={row.key}
          className={
            row.strong === true
              ? "flex justify-between gap-3 border-t pt-2 font-medium"
              : "flex justify-between gap-3"
          }
        >
          <dt className="min-w-0 break-words">{row.label}</dt>
          <dd className="shrink-0 tabular-nums">{row.amount}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Cómo se llega a lo que debería haber en el cajón (RN-CJ-07). */
export function BreakdownAmounts({
  openingFloatCents,
  breakdown,
}: {
  readonly openingFloatCents: Cents;
  readonly breakdown: CashBreakdown;
}) {
  const add = (cents: Cents) => `+${formatArs(cents)}`;
  const out = (cents: Cents) => `−${formatArs(cents)}`;
  return (
    <Amounts
      rows={[
        {
          key: "opening",
          label: "Monto inicial",
          amount: formatArs(openingFloatCents),
        },
        {
          key: "sales",
          label: "Ventas en efectivo",
          amount: add(breakdown.cashSalesCents),
        },
        {
          key: "deposits",
          label: "Aportes",
          amount: add(breakdown.depositsCents),
        },
        {
          key: "expenses",
          label: "Gastos",
          amount: out(breakdown.expensesCents),
        },
        {
          key: "suppliers",
          label: "Pagos a proveedores",
          amount: out(breakdown.supplierPaymentsCents),
        },
        {
          key: "withdrawals",
          label: "Retiros",
          amount: out(breakdown.withdrawalsCents),
        },
        {
          key: "refunds",
          label: "Devoluciones",
          amount: out(breakdown.refundsCents),
        },
        {
          key: "expected",
          label: "Debería haber",
          amount: formatArs(breakdown.expectedCashCents),
          strong: true,
        },
      ]}
    />
  );
}
