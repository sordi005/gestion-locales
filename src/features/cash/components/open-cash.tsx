"use client";

import { TriangleAlertIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { formatArs } from "@/shared/lib/money";
import type { Cents } from "@/shared/lib/money";
import { Alert, AlertDescription, AlertTitle } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/shared/ui/card";

import type { CashBreakdown } from "../domain/cash";
import type { LiveCash, MovementView } from "../domain/live-cash";
import { MANUAL_MOVEMENT_TYPES, MOVEMENT_LABELS } from "../domain/movements";
import type { ManualMovementType } from "../domain/movements";
import type { SupplierOption } from "../queries";
import { NOTICES, openingDifferenceText, personName } from "./messages";
import { MovementList } from "./movement-list";
import { MovementSheet } from "./movement-sheet";
import { VoidDialog } from "./void-dialog";

type OpenCashProps = {
  readonly locationId: string;
  readonly live: LiveCash;
  readonly writable: boolean;
  readonly suppliers: readonly SupplierOption[];
  readonly refreshing: boolean;
  /** Resuelve `false` sin conexión. */
  readonly onRefresh: () => Promise<boolean>;
  /** Hay una hoja abierta: un refresco automático tiene que esperar. */
  readonly onEditingChange: (editing: boolean) => void;
  readonly onNotice: (notice: string) => void;
  /** Algo salió bien: los avisos anteriores ya no corren. */
  readonly onSaved: () => void;
};

function Amounts({
  rows,
}: {
  readonly rows: ReadonlyArray<{
    readonly key: string;
    readonly label: string;
    readonly amount: string;
    readonly strong?: boolean;
  }>;
}) {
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

function ExpectedCash({
  openingFloatCents,
  breakdown,
}: {
  readonly openingFloatCents: Cents;
  readonly breakdown: CashBreakdown;
}) {
  const out = (cents: Cents) => `−${formatArs(cents)}`;
  return (
    <Card>
      <CardHeader>
        <CardDescription>Debería haber en el cajón</CardDescription>
        <CardTitle className="text-2xl tabular-nums">
          {formatArs(breakdown.expectedCashCents)}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <details>
          <summary className="flex min-h-11 cursor-pointer items-center underline underline-offset-4">
            Ver la cuenta
          </summary>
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
                amount: `+${formatArs(breakdown.cashSalesCents)}`,
              },
              {
                key: "deposits",
                label: "Aportes",
                amount: `+${formatArs(breakdown.depositsCents)}`,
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
        </details>
      </CardContent>
    </Card>
  );
}

function Collected({ live }: { readonly live: LiveCash }) {
  const others = live.otherMethods.map((method) => ({
    key: method.id,
    label: method.name,
    amount: formatArs(method.amountCents),
  }));
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold">Cobrado en el turno</h2>
      {live.cash === "visible" ? (
        <Amounts
          rows={[
            {
              key: "cash",
              label: "Efectivo",
              amount: formatArs(live.breakdown.cashSalesCents),
            },
            ...others,
            {
              key: "total",
              label: "Total vendido",
              amount: formatArs(live.totalSoldCents),
              strong: true,
            },
          ]}
        />
      ) : (
        <>
          {others.length === 0 ? (
            <p className="text-sm">No hay cobros con otros medios.</p>
          ) : (
            <Amounts rows={others} />
          )}
          <p className="text-sm text-muted-foreground">
            Lo vendido en efectivo se ve al cerrar la caja.
          </p>
        </>
      )}
    </section>
  );
}

/** La caja abierta: quién y con cuánto, lo cobrado, los movimientos y sus botones. */
export function OpenCash({
  locationId,
  live,
  writable,
  suppliers,
  refreshing,
  onRefresh,
  onEditingChange,
  onNotice,
  onSaved,
}: OpenCashProps) {
  const [sheetType, setSheetType] = useState<ManualMovementType | null>(null);
  const [voiding, setVoiding] = useState<MovementView | null>(null);
  // Después de cerrar sin confirmar, no se carga nada hasta ver la lista al día.
  const [checking, setChecking] = useState(false);
  const editing = sheetType !== null || voiding !== null;
  useEffect(() => {
    onEditingChange(editing);
    return () => onEditingChange(false);
  }, [editing, onEditingChange]);

  const heading = useRef<HTMLHeadingElement>(null);
  // Qué recibe el foco al cerrar una hoja: lo que la abrió, si sigue en pantalla.
  const opener = useRef<HTMLElement | null>(null);

  const restoreFocus = () => {
    const target = opener.current;
    const usable = target?.isConnected && !target.matches(":disabled");
    (usable ? target : heading.current)?.focus();
  };

  async function closeUnconfirmed(): Promise<boolean> {
    if (!(await onRefresh())) return false;
    opener.current = null; // El foco va a la lista, que es lo que hay que mirar.
    setChecking(true);
    setSheetType(null);
    setVoiding(null);
    onNotice(voiding === null ? NOTICES.unconfirmed : NOTICES.unconfirmedVoid);
    return true;
  }

  const openedBy = personName(live.openedByName);
  const difference = openingDifferenceText(live.openingDifferenceCents);

  return (
    <div className="flex max-w-lg flex-col gap-6">
      {live.forgotten ? (
        <Alert>
          <TriangleAlertIcon aria-hidden="true" />
          <AlertTitle>
            Esta caja está abierta desde {live.openedAtLabel}
          </AlertTitle>
          <AlertDescription>
            La abrió {openedBy}. Hay que contarla y cerrarla antes de abrir
            otra. Mientras tanto podés seguir vendiendo en esta.
          </AlertDescription>
        </Alert>
      ) : null}

      <section className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold">Caja abierta</h2>
        <p>
          La abrió {openedBy} · {live.openedAtLabel}
        </p>
        <p>
          Monto inicial:{" "}
          <span className="font-medium tabular-nums">
            {formatArs(live.openingFloatCents)}
          </span>
        </p>
        {difference === null ? null : (
          <p className="text-sm text-muted-foreground">
            Se abrió con {difference}.
          </p>
        )}
      </section>

      {live.cash === "visible" ? (
        <ExpectedCash
          openingFloatCents={live.openingFloatCents}
          breakdown={live.breakdown}
        />
      ) : null}

      {writable ? (
        <div
          role="group"
          aria-label="Cargar un movimiento"
          className="grid grid-cols-2 gap-2"
        >
          {MANUAL_MOVEMENT_TYPES.map((type) => (
            <Button
              key={type}
              type="button"
              variant="outline"
              className="h-12"
              disabled={checking && refreshing}
              onClick={(event) => {
                opener.current = event.currentTarget;
                setChecking(false);
                setSheetType(type);
              }}
            >
              {MOVEMENT_LABELS[type]}
            </Button>
          ))}
        </div>
      ) : null}

      <Collected live={live} />

      <section className="flex flex-col gap-2">
        <h2
          ref={heading}
          tabIndex={-1}
          className="text-lg font-semibold outline-none"
        >
          Movimientos
        </h2>
        <MovementList
          movements={live.movements}
          onVoid={
            live.canVoid
              ? (movement, button) => {
                  opener.current = button;
                  setVoiding(movement);
                }
              : null
          }
        />
        {writable && !live.canVoid ? (
          <p className="text-sm text-muted-foreground">
            Si te equivocaste, pedile al dueño o al encargado que lo anule.
          </p>
        ) : null}
      </section>

      <MovementSheet
        locationId={locationId}
        sessionId={live.sessionId}
        suppliers={suppliers}
        type={sheetType}
        restoreFocus={restoreFocus}
        onClose={() => setSheetType(null)}
        onCloseUnconfirmed={closeUnconfirmed}
        onSaved={() => {
          setSheetType(null);
          onSaved();
        }}
        onCashClosed={() => {
          setSheetType(null);
          onNotice(NOTICES.movementOnClosedCash);
        }}
      />
      <VoidDialog
        locationId={locationId}
        movement={voiding}
        restoreFocus={restoreFocus}
        onClose={() => setVoiding(null)}
        onCloseUnconfirmed={closeUnconfirmed}
        onVoided={() => {
          // El botón "Anular" de ese movimiento desaparece: el foco va a la lista.
          opener.current = null;
          setVoiding(null);
          onSaved();
        }}
        onCashClosed={() => {
          setVoiding(null);
          onNotice(NOTICES.voidOnClosedCash);
        }}
      />
    </div>
  );
}
