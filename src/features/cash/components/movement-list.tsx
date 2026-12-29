import { cn } from "cn";

import { formatArs } from "@/shared/lib/money";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";

import type { MovementView } from "../domain/live-cash";
import { MOVEMENT_LABELS, isCashIn } from "../domain/movements";
import { personName } from "./messages";

type MovementListProps = {
  readonly movements: readonly MovementView[];
  /** Sin esto, no se ofrece anular. */
  readonly onVoid:
    ((movement: MovementView, button: HTMLElement) => void) | null;
};

/** Los movimientos del turno, el último primero. Los anulados quedan, tachados. */
export function MovementList({ movements, onVoid }: MovementListProps) {
  if (movements.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Todavía no hay movimientos en este turno.
      </p>
    );
  }
  return (
    <ul aria-label="Movimientos" className="flex flex-col divide-y">
      {movements.map((movement) => {
        const voided = movement.status === "voided";
        const label = MOVEMENT_LABELS[movement.type];
        const amount = `${isCashIn(movement.type) ? "+" : "−"}${formatArs(movement.amountCents)}`;
        const detail = [movement.supplierName, movement.description]
          .filter((part) => part !== null)
          .join(" · ");
        return (
          <li
            key={movement.id}
            className="flex items-start justify-between gap-3 py-3"
          >
            <div className="flex min-w-0 flex-col gap-0.5">
              <p className="flex flex-wrap items-center gap-2 font-medium">
                {label}
                {voided ? <Badge variant="secondary">Anulado</Badge> : null}
              </p>
              {detail === "" ? null : (
                <p className="text-sm break-words">{detail}</p>
              )}
              <p className="text-sm text-muted-foreground">
                {movement.occurredAtLabel} · {personName(movement.authorName)}
              </p>
              {voided ? (
                <p className="text-sm break-words text-muted-foreground">
                  Lo anuló {personName(movement.voidedByName)}:{" "}
                  {movement.voidReason}
                </p>
              ) : null}
            </div>
            <div className="flex shrink-0 flex-col items-end gap-2">
              <p
                className={cn(
                  "font-medium tabular-nums",
                  voided && "text-muted-foreground",
                )}
              >
                {voided ? <del>{amount}</del> : amount}
              </p>
              {onVoid === null ||
              voided ||
              movement.type === "refund" ? null : (
                <Button
                  type="button"
                  variant="outline"
                  className="h-11"
                  aria-label={`Anular ${label} de ${formatArs(movement.amountCents)}`}
                  onClick={(event) => onVoid(movement, event.currentTarget)}
                >
                  Anular
                </Button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
