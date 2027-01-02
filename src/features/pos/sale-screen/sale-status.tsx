"use client";

import { useEffect } from "react";
import Link from "next/link";
import { CloudOffIcon, LockIcon, WifiIcon } from "lucide-react";

import { LOGIN_PATH } from "@/features/auth/routing";
import { Button } from "@/shared/ui/button";

import type { Connection } from "./connection";
import { noticeText } from "./messages";
import { useSale } from "./sale-context";

const CONNECTION = {
  online: { icon: WifiIcon, text: "En línea" },
  offline: { icon: CloudOffIcon, text: "Sin conexión: podés armar la venta" },
  signed_out: {
    icon: LockIcon,
    text: "Tu sesión venció. La venta queda guardada",
  },
  no_access: { icon: LockIcon, text: "Ya no tenés acceso a este local" },
} as const satisfies Record<Connection, unknown>;

/** Ingresar y volver a esta misma pantalla. */
export function LoginLink({ locationId }: { readonly locationId: string }) {
  const next = encodeURIComponent(`/l/${locationId}/vender`);
  return (
    <Button asChild variant="outline" className="h-11">
      <Link href={`${LOGIN_PATH}?next=${next}`} prefetch={false}>
        Ingresar
      </Link>
    </Button>
  );
}

export function ConnectionStatus() {
  const { connection, locationId } = useSale();
  const { icon: Icon, text } = CONNECTION[connection];
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <div role="status" className="flex items-center gap-1.5">
        <Icon aria-hidden="true" className="size-4 shrink-0" />
        <span>{text}</span>
      </div>
      {connection === "signed_out" ? (
        <LoginLink locationId={locationId} />
      ) : null}
    </div>
  );
}

/** Los avisos que solo cuentan algo ya hecho se van solos. */
const REMOVED_NOTICE_MS = 6_000;

export function SaleNotices() {
  const { state, act, lookingUp } = useSale();
  const { notice, prompt } = state;
  const clearsItself = notice?.kind === "line_removed";

  useEffect(() => {
    if (!clearsItself) return;
    const timer = setTimeout(
      () => act({ type: "dismiss_notice" }),
      REMOVED_NOTICE_MS,
    );
    return () => clearTimeout(timer);
  }, [clearsItself, notice, act]);

  // Un rechazo con algo abierto se muestra ahí adentro.
  const visible =
    notice !== null && !(notice.kind === "rejected" && prompt !== null);

  return (
    <div role="status" className="flex flex-col gap-2 text-sm empty:-mt-2">
      {lookingUp ? (
        <p className="text-muted-foreground">Buscando el código…</p>
      ) : null}
      {visible ? (
        <div className="flex items-center justify-between gap-2 rounded-lg border bg-card py-1 pl-3">
          <p className="min-w-0 break-words">{noticeText(notice)}</p>
          <Button
            type="button"
            variant="ghost"
            className="h-11 shrink-0"
            onClick={() => act({ type: "dismiss_notice" })}
          >
            Entendido
          </Button>
        </div>
      ) : null}
    </div>
  );
}
