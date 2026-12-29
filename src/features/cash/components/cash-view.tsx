"use client";

import { RefreshCwIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Alert, AlertDescription } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";

import type { CashReturnTo } from "../domain/open-href";
import type { OpenCashResult } from "../domain/open-result";
import type { CashScreen } from "../queries";
import { NOTICES, alreadyOpenNotice } from "./messages";
import { OpenCash } from "./open-cash";
import { OpenForm } from "./open-form";
import { useCashRefresh } from "./use-cash-refresh";

type CashViewProps = {
  readonly locationId: string;
  readonly screen: CashScreen;
  /** De dónde vino la persona (`?volver=`), ya validado. */
  readonly returnTo: CashReturnTo | null;
  /** La pantalla de venta, o `null` mientras no esté construida. */
  readonly sellHref: string | null;
};

/**
 * La pantalla de caja (C-22). El estado lo resuelve el servidor en cada render; acá vive
 * solo lo que tiene que sobrevivir al cambio de "cerrada" a "abierta": el aviso.
 */
export function CashView({
  locationId,
  screen,
  returnTo,
  sellHref,
}: CashViewProps) {
  const router = useRouter();
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const { refresh, refreshing, offline, markOnline } = useCashRefresh(editing);

  function onOpen(result: OpenCashResult) {
    markOnline();
    if (result.status === "already_open") {
      // No salta a la venta: conviene que lea quién la abrió y con cuánto (D5).
      setNotice(
        alreadyOpenNotice(result.openedByName, result.openingFloatCents),
      );
      return;
    }
    setNotice(null);
    if (returnTo === "vender" && sellHref !== null) router.replace(sellHref);
  }

  return (
    <div className="flex flex-1 flex-col gap-4 px-4 py-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Caja</h1>
        <div className="flex items-center gap-2">
          <span className="text-sm text-muted-foreground">
            Actualizado {screen.updatedAtLabel}
          </span>
          <Button
            type="button"
            variant="outline"
            className="h-11"
            disabled={refreshing}
            onClick={() => void refresh()}
          >
            <RefreshCwIcon data-icon="inline-start" />
            Actualizar
          </Button>
        </div>
      </div>

      {offline ? (
        <Alert className="max-w-lg">
          <AlertDescription>{NOTICES.offline}</AlertDescription>
        </Alert>
      ) : null}
      {notice === null ? null : (
        <Alert className="max-w-lg">
          <AlertDescription className="flex flex-col items-start gap-3">
            {notice}
            <Button
              type="button"
              variant="outline"
              className="h-11"
              onClick={() => setNotice(null)}
            >
              Entendido
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {screen.status === "open" && sellHref !== null ? (
        <Button asChild className="h-11 max-w-lg">
          <Link href={sellHref}>Ir a vender</Link>
        </Button>
      ) : null}

      {screen.status === "no_register" ? (
        <p>
          Este local no tiene ninguna caja activa. Avisale al dueño del
          comercio.
        </p>
      ) : null}
      {screen.status === "closed" ? (
        screen.writable ? (
          <OpenForm
            locationId={locationId}
            lastClose={screen.lastClose}
            onOpen={onOpen}
          />
        ) : (
          <p>La caja está cerrada.</p>
        )
      ) : null}
      {screen.status === "open" ? (
        <OpenCash
          // Otra sesión es otra caja: nada escrito para la anterior pasa a la nueva.
          key={screen.live.sessionId}
          locationId={locationId}
          live={screen.live}
          writable={screen.writable}
          suppliers={screen.suppliers}
          refreshing={refreshing}
          onRefresh={refresh}
          onEditingChange={setEditing}
          onNotice={setNotice}
          onSaved={() => {
            markOnline();
            setNotice(null);
          }}
        />
      ) : null}
    </div>
  );
}
