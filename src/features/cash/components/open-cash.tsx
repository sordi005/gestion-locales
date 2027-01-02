"use client";

import { TriangleAlertIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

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
import { cashCloseHref } from "../domain/open-href";
import type { SupplierOption } from "../queries";
import { Amounts, BreakdownAmounts } from "./amounts";
import { NOTICES, openingDifferenceText, personName } from "./messages";
import type { SavedMovement } from "./messages";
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
  /** Se abrió una hoja (`true`) o ya no queda nada de ella en pantalla (`false`). */
  readonly onSheetChange: (up: boolean) => void;
  readonly onNotice: (notice: string) => void;
  /** Se cerró una hoja sin saber si se guardó. */
  readonly onUnconfirmed: (what: "movement" | "void") => void;
  /** Algo salió bien: los avisos anteriores ya no corren. */
  readonly onSaved: (movement: SavedMovement | null) => void;
  /** La confirmación del último movimiento, arriba de los botones (D14). */
  readonly savedStatus: ReactNode;
};

function ExpectedCash({
  openingFloatCents,
  breakdown,
}: {
  readonly openingFloatCents: Cents;
  readonly breakdown: CashBreakdown;
}) {
  const amount = formatArs(breakdown.expectedCashCents);
  return (
    <Card>
      <CardHeader>
        <CardDescription>Debería haber en el cajón</CardDescription>
        <CardTitle
          className="leading-tight font-semibold whitespace-nowrap tabular-nums"
          // 36 px; un monto largo se achica al ancho de la tarjeta (cqi), que si no lo recorta.
          // 0,58 es el ancho medio de un carácter de un monto, en `em`.
          style={{
            fontSize: `min(2.25rem, ${(100 / (amount.length * 0.58)).toFixed(2)}cqi)`,
          }}
        >
          {amount}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        {breakdown.expectedCashCents < 0 ? (
          <Alert role="note">
            <TriangleAlertIcon aria-hidden="true" />
            <AlertTitle>La cuenta da menos de $ 0</AlertTitle>
            <AlertDescription>
              En un cajón no puede haber plata negativa. Fijate si la caja se
              abrió con más plata de la que se anotó, si falta cargar un aporte
              o si hay un movimiento mal cargado.
            </AlertDescription>
          </Alert>
        ) : null}
        <details>
          <summary className="flex min-h-11 cursor-pointer items-center underline underline-offset-4">
            Ver la cuenta
          </summary>
          <BreakdownAmounts
            openingFloatCents={openingFloatCents}
            breakdown={breakdown}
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
  onSheetChange,
  onNotice,
  onUnconfirmed,
  onSaved,
  savedStatus,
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
  // Si la caja se cerró con una hoja abierta, la hoja se va con esta pantalla.
  useEffect(() => () => onSheetChange(false), [onSheetChange]);

  const heading = useRef<HTMLHeadingElement>(null);
  // Qué recibe el foco al cerrar una hoja: lo que la abrió, si sigue en pantalla.
  const opener = useRef<HTMLElement | null>(null);

  const restoreFocus = () => {
    const target = opener.current;
    const usable = target?.isConnected && !target.matches(":disabled");
    (usable ? target : heading.current)?.focus();
    onSheetChange(false);
  };

  async function closeUnconfirmed(): Promise<boolean> {
    if (!(await onRefresh())) return false;
    opener.current = null; // El foco va a la lista, que es lo que hay que mirar.
    setChecking(true);
    setSheetType(null);
    setVoiding(null);
    onUnconfirmed(voiding === null ? "movement" : "void");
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
          <AlertDescription className="flex flex-col items-start gap-3">
            <span>
              La abrió {openedBy}. Hay que contarla y cerrarla antes de abrir
              otra. Mientras tanto podés seguir vendiendo en esta.
            </span>
            {writable ? (
              <Button asChild className="h-11">
                <Link href={cashCloseHref(locationId)}>
                  Contar y cerrar la caja
                </Link>
              </Button>
            ) : null}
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

      <div>
        {savedStatus}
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
                  onSheetChange(true);
                  setSheetType(type);
                }}
              >
                {MOVEMENT_LABELS[type]}
              </Button>
            ))}
          </div>
        ) : null}
      </div>
      {writable ? (
        <Button asChild variant="outline" className="h-12">
          <Link href={cashCloseHref(locationId)}>Cerrar la caja</Link>
        </Button>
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
                  onSheetChange(true);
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
        onSaved={(movement) => {
          setSheetType(null);
          onSaved(movement);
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
          onSaved(null);
        }}
        onCashClosed={() => {
          setVoiding(null);
          onNotice(NOTICES.voidOnClosedCash);
        }}
      />
    </div>
  );
}
