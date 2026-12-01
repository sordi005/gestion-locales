"use client";

import { useRef, useState } from "react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/shared/ui/alert-dialog";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Spinner } from "@/shared/ui/spinner";

import {
  disableMembership,
  reactivateMembership,
  resendInvitation,
} from "../actions";
import type { AdminResult } from "../domain/results";
import {
  ROLE_LABELS,
  STATUS_LABELS,
  memberActions,
  memberDisplayName,
  memberLocationsLabel,
  type LocationView,
  type MemberView,
  type MembershipStatus,
} from "../domain/views";
import { ErrorNotice, SuccessNotice, WarningNotice } from "./form-controls";
import { InviteLinkDialog, type InviteLink } from "./invite-link-dialog";

type MemberRowProps = {
  readonly member: MemberView;
  readonly organizationId: string;
  readonly organizationName: string;
  readonly locations: readonly LocationView[];
};

type Busy = "disable" | "reactivate" | "resend" | null;
type Confirm = "disable" | "reactivate" | null;

type Feedback = {
  readonly error?: string;
  readonly success?: string;
  readonly warning?: string;
};

const BUTTON_CLASS = "min-h-11";

const CONFIRM_COPY = {
  disable: {
    title: (name: string) => `¿Deshabilitar a ${name}?`,
    description: (organization: string) =>
      `Deja de poder entrar a ${organization} en su próximo toque.`,
    confirm: "Deshabilitar",
    pending: "Deshabilitando…",
  },
  reactivate: {
    title: (name: string) => `¿Reactivar a ${name}?`,
    description: (organization: string) =>
      `Vuelve a poder entrar a ${organization} con su rol y sus locales de antes.`,
    confirm: "Reactivar",
    pending: "Reactivando…",
  },
} as const;

/**
 * Una persona del equipo (C-07, D9). Una sola fila para celular y PC (apila en
 * celular, se reparte en PC). Los botones dependen del estado (`memberActions`):
 * "Deshabilitar" y "Reactivar" piden confirmación con un `AlertDialog`;
 * "Reenviar invitación" no, pero muestra un Spinner y no se dispara dos veces. El
 * resultado de cada acción (con sus errores en castellano) se ve junto a la fila.
 * Al terminar bien, la fila muestra el estado nuevo enseguida; cuando el servidor
 * vuelve a mandar la lista (`revalidatePath`) manda el estado del servidor.
 */
export function MemberRow({
  member,
  organizationId,
  organizationName,
  locations,
}: MemberRowProps) {
  const name = memberDisplayName(member);

  // Estado propio hasta que el servidor mande otro: ver el comentario de arriba.
  const [serverStatus, setServerStatus] = useState(member.status);
  const [override, setOverride] = useState<MembershipStatus | null>(null);
  if (member.status !== serverStatus) {
    setServerStatus(member.status);
    setOverride(null);
  }
  const status = override ?? member.status;

  const [busy, setBusy] = useState<Busy>(null);
  const inFlight = useRef(false);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [feedback, setFeedback] = useState<Feedback>({});
  const [link, setLink] = useState<InviteLink | null>(null);

  const actions = memberActions({
    status,
    invitationPending: member.invitationPending,
  });

  /** Corre una acción una sola vez a la vez (el ref corta el segundo toque). */
  async function run(kind: Exclude<Busy, null>, work: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(kind);
    setFeedback({});
    try {
      await work();
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  }

  async function changeStatus(
    kind: "disable" | "reactivate",
    call: (input: unknown) => Promise<AdminResult<unknown>>,
    next: MembershipStatus,
  ) {
    await run(kind, async () => {
      const result = await call({ membershipId: member.membershipId });
      setConfirm(null);
      if (result.ok) {
        setOverride(next);
      } else {
        setFeedback({ error: result.error.message });
      }
    });
  }

  async function resend() {
    await run("resend", async () => {
      const result = await resendInvitation({
        organizationId,
        membershipId: member.membershipId,
      });
      if (!result.ok) {
        setFeedback({ error: result.error.message });
        return;
      }
      const outcome = result.value;
      const warning =
        outcome.warning === undefined ? {} : { warning: outcome.warning };
      if (outcome.kind === "link") {
        setLink({
          url: outcome.url,
          personName: name,
          notice: outcome.notice,
        });
        setFeedback(warning);
      } else {
        setFeedback({
          success: `Le reenviamos la invitación a ${outcome.email}. ${outcome.notice}`,
          ...warning,
        });
      }
    });
  }

  const confirmCopy = confirm === null ? null : CONFIRM_COPY[confirm];

  return (
    <li className="flex flex-col gap-3 rounded-xl border bg-card p-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium break-words">{name}</span>
            <Badge variant={status === "active" ? "secondary" : "outline"}>
              {STATUS_LABELS[status]}
            </Badge>
            {member.invitationPending ? (
              <Badge variant="outline">Invitación pendiente</Badge>
            ) : null}
          </div>
          <p className="text-sm break-all text-muted-foreground">
            {member.email}
          </p>
          <p className="text-sm">
            {ROLE_LABELS[member.role]}
            {" · "}
            {memberLocationsLabel(member, locations)}
          </p>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row md:justify-end">
          {actions.resend ? (
            <Button
              type="button"
              variant="outline"
              className={BUTTON_CLASS}
              disabled={busy !== null}
              aria-label={
                busy === "resend" ? undefined : `Reenviar invitación a ${name}`
              }
              onClick={() => void resend()}
            >
              {busy === "resend" ? (
                <>
                  <Spinner aria-label="Reenviando" />
                  Reenviando…
                </>
              ) : (
                "Reenviar invitación"
              )}
            </Button>
          ) : null}
          {actions.disable ? (
            <Button
              type="button"
              variant="outline"
              className={BUTTON_CLASS}
              disabled={busy !== null}
              aria-label={`Deshabilitar a ${name}`}
              onClick={() => setConfirm("disable")}
            >
              Deshabilitar
            </Button>
          ) : null}
          {actions.reactivate ? (
            <Button
              type="button"
              variant="outline"
              className={BUTTON_CLASS}
              disabled={busy !== null}
              aria-label={`Reactivar a ${name}`}
              onClick={() => setConfirm("reactivate")}
            >
              Reactivar
            </Button>
          ) : null}
        </div>
      </div>

      {feedback.error === undefined ? null : (
        <ErrorNotice message={feedback.error} />
      )}
      {feedback.success === undefined ? null : (
        <SuccessNotice message={feedback.success} />
      )}
      {feedback.warning === undefined ? null : (
        <WarningNotice message={feedback.warning} />
      )}

      <AlertDialog
        open={confirm !== null}
        onOpenChange={(open) => {
          // Mientras la acción corre no se cierra (ni con Escape).
          if (!open && busy === null) setConfirm(null);
        }}
      >
        {confirmCopy === null || confirm === null ? null : (
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{confirmCopy.title(name)}</AlertDialogTitle>
              <AlertDialogDescription>
                {confirmCopy.description(organizationName)}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel
                className={BUTTON_CLASS}
                disabled={busy !== null}
              >
                Cancelar
              </AlertDialogCancel>
              <AlertDialogAction
                className={BUTTON_CLASS}
                variant={confirm === "disable" ? "destructive" : "default"}
                disabled={busy !== null}
                onClick={(event) => {
                  // Sin esto Radix cerraría el diálogo antes de que la acción termine.
                  event.preventDefault();
                  void (confirm === "disable"
                    ? changeStatus("disable", disableMembership, "disabled")
                    : changeStatus(
                        "reactivate",
                        reactivateMembership,
                        "active",
                      ));
                }}
              >
                {busy === confirm ? (
                  <>
                    <Spinner
                      aria-label={confirmCopy.pending.replace("…", "")}
                    />
                    {confirmCopy.pending}
                  </>
                ) : (
                  confirmCopy.confirm
                )}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        )}
      </AlertDialog>

      <InviteLinkDialog link={link} onClose={() => setLink(null)} />
    </li>
  );
}
