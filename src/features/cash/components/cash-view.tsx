"use client";

import { RefreshCwIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";

import { Alert, AlertDescription } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";

import type { CashReturnTo } from "../domain/open-href";
import type { OpenCashResult } from "../domain/open-result";
import type { CashScreen } from "../queries";
import { cashSummaryHref } from "../domain/open-href";
import { NOTICES, alreadyOpenNotice, savedNotice } from "./messages";
import type { SavedMovement } from "./messages";
import { OpenCash } from "./open-cash";
import { OpenForm } from "./open-form";
import { SavedMovementStatus } from "./saved-movement";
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
 * Un aviso para leer. El de "no pudimos confirmar" guarda de qué caja habla: qué decir
 * depende de si esa caja sigue abierta, y eso puede cambiar con un refresco (D13).
 */
type Notice =
  | { readonly kind: "text"; readonly text: string }
  | {
      readonly kind: "unconfirmed";
      readonly what: "movement" | "void";
      readonly sessionId: string;
    };

function noticeContent(notice: Notice, screen: CashScreen) {
  if (notice.kind === "text") return { text: notice.text, summaryId: null };
  const { sessionId } = notice;
  const isVoid = notice.what === "void";
  if (screen.status === "open" && screen.live.sessionId === sessionId) {
    return {
      text: isVoid ? NOTICES.unconfirmedVoid : NOTICES.unconfirmed,
      summaryId: null,
    };
  }
  const canSeeSummary =
    screen.status === "closed"
      ? screen.lastClose?.summarySessionId === sessionId
      : screen.status === "open" && screen.live.cash === "visible";
  const text = isVoid
    ? NOTICES.unconfirmedVoidClosed
    : NOTICES.unconfirmedClosed;
  return canSeeSummary
    ? { text, summaryId: sessionId }
    : { text: `${text} ${NOTICES.askForSummary}`, summaryId: null };
}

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
  const [notice, setNotice] = useState<Notice | null>(null);
  const [saved, setSaved] = useState<SavedMovement | null>(null);
  // Mientras quede algo de una hoja en pantalla, el resto está oculto para el lector.
  const [sheetUp, setSheetUp] = useState(false);
  const [editing, setEditing] = useState(false);
  const { refresh, refreshing, offline, markOnline } = useCashRefresh(editing);

  const onSheetChange = useCallback((up: boolean) => {
    setSheetUp(up);
    if (up) setSaved(null);
  }, []);

  function onOpen(result: OpenCashResult) {
    markOnline();
    if (result.status === "already_open") {
      // No salta a la venta: conviene que lea quién la abrió y con cuánto (D5).
      setNotice({
        kind: "text",
        text: alreadyOpenNotice(result.openedByName, result.openingFloatCents),
      });
      return;
    }
    setNotice(null);
    setSaved(null);
    if (returnTo === "vender" && sellHref !== null) router.replace(sellHref);
  }

  const shown = notice === null ? null : noticeContent(notice, screen);
  const savedStatus = (
    <SavedMovementStatus
      message={
        saved === null || sheetUp
          ? null
          : savedNotice(
              saved,
              screen.status === "open" &&
                screen.live.sessionId === saved.sessionId,
            )
      }
      onDismiss={() => setSaved(null)}
    />
  );
  const lastSummaryId =
    screen.status === "closed"
      ? (screen.lastClose?.summarySessionId ?? null)
      : null;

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
      {shown === null ? null : (
        <Alert className="max-w-lg">
          <AlertDescription className="flex flex-col items-start gap-3">
            {shown.text}
            {shown.summaryId === null ? null : (
              <Button asChild className="h-11">
                <Link href={cashSummaryHref(locationId, shown.summaryId)}>
                  Ver el resumen
                </Link>
              </Button>
            )}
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
        <Button
          asChild
          variant="outline"
          className="h-11 max-w-lg border-primary text-primary hover:text-primary"
        >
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
        <div className="max-w-lg">{savedStatus}</div>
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
      {lastSummaryId === null ? null : (
        <Button asChild variant="outline" className="h-11 max-w-lg">
          <Link href={cashSummaryHref(locationId, lastSummaryId)}>
            Ver el resumen del último cierre
          </Link>
        </Button>
      )}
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
          onSheetChange={onSheetChange}
          onNotice={(text) => setNotice({ kind: "text", text })}
          onUnconfirmed={(what) =>
            setNotice({
              kind: "unconfirmed",
              what,
              sessionId: screen.live.sessionId,
            })
          }
          savedStatus={savedStatus}
          onSaved={(movement) => {
            markOnline();
            setNotice(null);
            setSaved(movement);
          }}
        />
      ) : null}
    </div>
  );
}
