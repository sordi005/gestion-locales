"use client";

import { PrinterIcon } from "lucide-react";
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";

import { formatArs } from "@/shared/lib/money";
import type { Cents } from "@/shared/lib/money";
import { Button } from "@/shared/ui/button";

import type { CloseSummary as Summary } from "../close-queries";
import { billLabel, closeResultText } from "../domain/close";
import { Amounts, BreakdownAmounts } from "./amounts";
import { personName } from "./messages";
import { MovementList } from "./movement-list";

type CloseSummaryProps = {
  readonly summary: Summary;
  readonly locationName: string;
  /** Lo que sigue después de cerrar (volver a la caja, cerrar sesión): lo pone la página. */
  readonly actions: ReactNode;
};

const salesText = (count: number, cents: Cents) =>
  `${count} ${count === 1 ? "venta" : "ventas"} por ${formatArs(cents)}`;
const voidedText = (count: number, cents: Cents) =>
  `${count} ${count === 1 ? "anulada" : "anuladas"} por ${formatArs(cents)}`;

function Section({
  title,
  children,
}: {
  readonly title: string;
  readonly children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

/** El resumen del turno, desde lo que quedó congelado al cerrar (C-23, D8). */
export function CloseSummary({
  summary,
  locationName,
  actions,
}: CloseSummaryProps) {
  const { breakdown, countDetail, sales, methods, movements } = summary;
  const result = useRef<HTMLHeadingElement>(null);
  useEffect(() => result.current?.focus(), []);

  // Un cajón vacío contado por billetes no tiene ninguna fila.
  const showsCount =
    countDetail !== null &&
    (countDetail.denominations.length > 0 ||
      countDetail.looseCents !== undefined);

  const breakdownAmounts = (
    <BreakdownAmounts
      openingFloatCents={summary.openingFloatCents}
      breakdown={breakdown}
    />
  );

  return (
    <div className="flex max-w-lg flex-1 flex-col gap-6 px-4 py-6">
      <header className="flex flex-col gap-1">
        {/* En el papel no salen el menú ni el encabezado, y "hoy" no dice nada. */}
        <p className="hidden print:block">
          {locationName} · Cierre del {summary.closedAtDate}
        </p>
        <h1
          ref={result}
          tabIndex={-1}
          className="text-2xl font-semibold tracking-tight tabular-nums outline-none"
        >
          {closeResultText(summary.differenceCents)}
        </h1>
        <p className="text-sm text-muted-foreground">
          La abrió {personName(summary.openedByName)} · {summary.openedAtLabel}
        </p>
        <p className="text-sm text-muted-foreground">
          La cerró {personName(summary.closedByName)} · {summary.closedAtLabel}
        </p>
      </header>

      <section aria-label="Arqueo" className="flex flex-col gap-3">
        <Amounts
          rows={[
            {
              key: "expected",
              label: "Debería haber",
              amount: formatArs(breakdown.expectedCashCents),
            },
            {
              key: "counted",
              label: "Contado",
              amount: formatArs(summary.countedCents),
            },
          ]}
        />
        {breakdown.expectedCashCents < 0 ? (
          <p className="text-sm">
            La cuenta dio menos de $ 0, y en un cajón no puede haber plata
            negativa. Puede ser que la caja se haya abierto con más plata de la
            que se anotó, que falte cargar un aporte o que haya un movimiento
            mal cargado.
          </p>
        ) : null}
        {summary.note === null ? null : (
          <p className="break-words">
            <span className="font-medium">Nota:</span> {summary.note}
          </p>
        )}
        <details className="print:hidden">
          <summary className="flex min-h-11 cursor-pointer items-center underline underline-offset-4">
            Ver la cuenta
          </summary>
          {breakdownAmounts}
        </details>
        <div className="hidden print:block">{breakdownAmounts}</div>
      </section>

      {!showsCount ? null : (
        <Section title="Billetes contados">
          <Amounts
            rows={[
              ...countDetail.denominations.map((bill) => ({
                key: String(bill.valueCents),
                label: `${bill.quantity} × ${billLabel(bill.valueCents)}`,
                amount: formatArs(bill.valueCents * bill.quantity),
              })),
              ...(countDetail.looseCents === undefined
                ? []
                : [
                    {
                      key: "loose",
                      label: "Monedas y lo suelto",
                      amount: formatArs(countDetail.looseCents),
                    },
                  ]),
            ]}
          />
        </Section>
      )}

      <Section title="Ventas">
        <div>
          <p>{salesText(sales.completedCount, sales.completedCents)}</p>
          {sales.voidedCount === 0 ? null : (
            <p>{voidedText(sales.voidedCount, sales.voidedCents)}</p>
          )}
        </div>
        {methods.length === 0 ? null : (
          <ul aria-label="Cobrado por medio" className="flex flex-col gap-2">
            {methods.map((method) => (
              <li key={method.id}>
                <p className="flex justify-between gap-3">
                  <span className="min-w-0 break-words">{method.name}</span>
                  <span className="shrink-0 tabular-nums">
                    {formatArs(method.systemCents)}
                  </span>
                </p>
                {method.declaredCents === null ||
                method.differenceCents === null ? null : (
                  <p className="text-sm text-muted-foreground tabular-nums">
                    La plataforma dice {formatArs(method.declaredCents)} ·
                    Diferencia {formatArs(method.differenceCents)}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Movimientos">
        {movements.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No hubo movimientos en este turno.
          </p>
        ) : (
          <MovementList movements={movements} onVoid={null} />
        )}
      </Section>

      <div className="flex flex-col gap-2 print:hidden">
        <Button
          type="button"
          variant="outline"
          className="h-11"
          onClick={() => window.print()}
        >
          <PrinterIcon data-icon="inline-start" />
          Imprimir
        </Button>
        {actions}
      </div>
    </div>
  );
}
