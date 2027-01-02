"use client";

import { useRef, useState } from "react";

import { QuickCreateProduct } from "@/features/catalog/components";
import { newSaleId } from "@/shared/lib/ids";
import { formatArs } from "@/shared/lib/money";
import {
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogFooter,
} from "@/shared/ui/alert-dialog";
import { Button } from "@/shared/ui/button";
import { DialogFooter } from "@/shared/ui/dialog";

import { hotkeyHelp } from "../domain/hotkeys";
import type { SalePrompt } from "../domain/sale-state";
import { localTimeLabel } from "./local-time";
import { ManualItemDialog } from "./manual-item-dialog";
import { PromptAlert, PromptDialog } from "./prompt-dialog";
import { QuantityDialog } from "./quantity-dialog";
import { useSale } from "./sale-context";
import { availableHotkeys } from "./sale-hotkeys";
import { SearchDialog } from "./search-dialog";

/** La pregunta abierta. Cada una se monta de cero: nada de la anterior queda escrito. */
export function SalePrompts() {
  const { prompt } = useSale().state;
  return prompt === null ? null : <Prompt key={prompt.id} prompt={prompt} />;
}

function Prompt({ prompt }: { readonly prompt: SalePrompt }) {
  const { state, act, organizationId } = useSale();
  const promptId = prompt.id;
  const close = () => act({ type: "dismiss_prompt", promptId });
  const chooseManual = () => act({ type: "choose_manual", promptId });

  switch (prompt.kind) {
    case "unknown_code": {
      const { scan } = prompt;
      return (
        <QuickCreateProduct
          open
          origin="sale"
          orgId={organizationId}
          scan={scan}
          onCancel={close}
          onSellAsManualItem={chooseManual}
          onDone={({ product, notice }) =>
            act({
              type: "offer_product",
              promptId,
              product,
              multiplier: scan.multiplier,
              scan,
              note: notice,
            })
          }
        />
      );
    }

    case "price":
      return (
        <QuickCreateProduct
          open
          mode="price"
          origin="sale"
          orgId={organizationId}
          product={prompt.product}
          scan={prompt.scan}
          onCancel={close}
          onSellAsManualItem={chooseManual}
          onDone={(outcome) =>
            act({
              type: "answer_price",
              promptId,
              result:
                outcome.priceResult === "taken"
                  ? { kind: "taken", product: outcome.product }
                  : {
                      kind: outcome.priceResult,
                      unitPriceCents: outcome.typedPriceCents,
                    },
            })
          }
        />
      );

    case "weight": {
      const { product } = prompt;
      const line = state.cart.lines.find(
        (l) => l.itemType === "product" && l.productId === product.id,
      );
      return (
        <QuantityDialog
          description={product.name}
          unit="kg"
          unitPriceCents={prompt.unitPriceCents}
          initialMilli={null}
          alreadyMilli={line?.quantityMilli ?? null}
          submitLabel="Agregar"
          onSubmit={(quantityMilli) =>
            act({ type: "answer_weight", promptId, quantityMilli })
          }
          onClose={close}
        />
      );
    }

    case "edit_quantity": {
      const line = state.cart.lines.find((l) => l.key === prompt.key);
      if (line === undefined) return null;
      return (
        <QuantityDialog
          description={line.description}
          unit={line.itemType === "product" ? line.unit : "unit"}
          unitPriceCents={line.unitPriceCents}
          initialMilli={line.quantityMilli}
          alreadyMilli={null}
          submitLabel="Guardar"
          onSubmit={(quantityMilli) =>
            act({ type: "answer_quantity", promptId, quantityMilli })
          }
          onClose={close}
        />
      );
    }

    case "manual_item":
      return (
        <ManualItemDialog
          prompt={prompt}
          onSubmit={(description, unitPriceCents) =>
            act({
              type: "add_manual_item",
              promptId,
              description,
              unitPriceCents,
            })
          }
          onClose={close}
        />
      );

    case "search":
      return (
        <SearchDialog
          onChoose={(product) =>
            act({
              type: "offer_product",
              promptId,
              product,
              multiplier: null,
              scan: null,
            })
          }
          onManualItem={chooseManual}
          onClose={close}
        />
      );

    case "inactive":
      return (
        <PromptAlert
          title={`${prompt.product.name} está desactivado`}
          description="No se vende como producto. Podés venderlo como ítem manual: no baja stock."
          onClose={close}
        >
          <AlertDialogFooter>
            <AlertDialogCancel>No agregar</AlertDialogCancel>
            <Button type="button" onClick={chooseManual}>
              Vender como ítem manual
            </Button>
          </AlertDialogFooter>
        </PromptAlert>
      );

    case "confirm_removal":
      return (
        <ConfirmRemoval
          description={prompt.description}
          onRemove={() => act({ type: "remove_line", key: prompt.key })}
          onClose={close}
        />
      );

    case "confirm_cancel":
      return <ConfirmCancel onClose={close} />;

    case "confirm_leave":
      return <ConfirmLeave prompt={prompt} onClose={close} />;

    case "stale_cart":
      return <StaleCart updatedAt={prompt.updatedAt} onClose={close} />;

    case "help":
      return <HotkeyHelp onClose={close} />;
  }
}

function ConfirmRemoval({
  description,
  onRemove,
  onClose,
}: {
  readonly description: string;
  readonly onRemove: () => void;
  readonly onClose: () => void;
}) {
  // `Enter` la quita y `Esc` la deja: la persona ya pidió restar la última.
  const remove = useRef<HTMLButtonElement>(null);
  return (
    <PromptAlert
      title={`¿Quitar ${description} de la venta?`}
      description="Es la última unidad."
      onClose={onClose}
      initialFocus={remove}
    >
      <AlertDialogFooter>
        <AlertDialogCancel>Dejarlo</AlertDialogCancel>
        <Button ref={remove} type="button" onClick={onRemove}>
          Quitar
        </Button>
      </AlertDialogFooter>
    </PromptAlert>
  );
}

function ConfirmCancel({ onClose }: { readonly onClose: () => void }) {
  const { startNewSale } = useSale();
  return (
    <PromptAlert
      title="¿Cancelar la venta?"
      description="Se borran todos los productos cargados."
      onClose={onClose}
    >
      <AlertDialogFooter>
        <AlertDialogCancel>Seguir con la venta</AlertDialogCancel>
        <AlertDialogAction variant="destructive" onClick={startNewSale}>
          Sí, cancelar la venta
        </AlertDialogAction>
      </AlertDialogFooter>
    </PromptAlert>
  );
}

function ConfirmLeave({
  prompt,
  onClose,
}: {
  readonly prompt: Extract<SalePrompt, { kind: "confirm_leave" }>;
  readonly onClose: () => void;
}) {
  const { act, timeZone } = useSale();
  const { id: promptId, soldAt, totalCents } = prompt;
  const [time] = useState(() =>
    soldAt === null
      ? null
      : localTimeLabel(new Date(soldAt), new Date(), timeZone),
  );
  const which =
    time === null
      ? `La de ${formatArs(totalCents)}`
      : `La de las ${time}, por ${formatArs(totalCents)},`;
  return (
    <PromptAlert
      title="¿Dejar esta venta sin confirmar?"
      description={`${which} puede haber quedado registrada. Anotala y no la cobres de nuevo sin revisar antes si está.`}
      onClose={onClose}
    >
      <AlertDialogFooter>
        <AlertDialogCancel>Seguir con esta venta</AlertDialogCancel>
        <AlertDialogAction
          variant="destructive"
          onClick={() =>
            act({ type: "leave_unconfirmed", promptId, saleId: newSaleId() })
          }
        >
          Dejarla y empezar otra
        </AlertDialogAction>
      </AlertDialogFooter>
    </PromptAlert>
  );
}

function StaleCart({
  updatedAt,
  onClose,
}: {
  readonly updatedAt: number;
  readonly onClose: () => void;
}) {
  const { startNewSale, timeZone } = useSale();
  const [since] = useState(() =>
    localTimeLabel(new Date(updatedAt), new Date(), timeZone),
  );
  return (
    <PromptAlert
      title="Hay una venta sin terminar"
      description={`El último cambio fue a las ${since}. ¿Seguís con esa venta?`}
      onClose={onClose}
    >
      <AlertDialogFooter>
        <AlertDialogAction variant="outline" onClick={startNewSale}>
          Empezar de nuevo
        </AlertDialogAction>
        <AlertDialogCancel variant="default">Seguir</AlertDialogCancel>
      </AlertDialogFooter>
    </PromptAlert>
  );
}

function HotkeyHelp({ onClose }: { readonly onClose: () => void }) {
  const sale = useSale();
  const help =
    sale.state.phase.kind === "cart"
      ? hotkeyHelp("cart", availableHotkeys(sale))
      : hotkeyHelp("checkout");
  return (
    <PromptDialog title="Atajos del teclado" onClose={onClose}>
      <dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-4 gap-y-2">
        {help.map(({ keys, label }) => (
          <div key={keys} className="contents">
            <dt>
              <kbd className="rounded border bg-muted px-1.5 py-0.5 font-mono text-xs">
                {keys}
              </kbd>
            </dt>
            <dd>{label}</dd>
          </div>
        ))}
      </dl>
      <DialogFooter>
        <Button type="button" autoFocus onClick={onClose}>
          Cerrar
        </Button>
      </DialogFooter>
    </PromptDialog>
  );
}
