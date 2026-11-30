"use client";

import { useId, useState } from "react";

import { Button } from "@/shared/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/dialog";
import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";

import { ErrorNotice } from "./form-controls";

export type InviteLink = {
  readonly url: string;
  /** A quién hay que mandárselo (va en la advertencia). */
  readonly personName: string;
  /** Aviso de un reenvío: "El link anterior ya no sirve.". */
  readonly notice?: string;
};

type InviteLinkDialogProps = {
  /** El link, o `null` si no hay nada que mostrar. Lo guarda quien abre el diálogo. */
  readonly link: InviteLink | null;
  /** Cerrar: quien lo guardaba BORRA el link (nunca vuelve a mostrarse). */
  readonly onClose: () => void;
};

const COPY_FAILED = "No se pudo copiar: seleccioná el link y copialo a mano.";

/**
 * Muestra UNA vez el link de una invitación (modo `link`, staging) para copiarlo y
 * mandarlo por WhatsApp. El link es una llave: quien lo abre primero define la
 * contraseña de la cuenta. Por eso no se guarda en ningún lado (ni
 * `localStorage`/`sessionStorage`, ni la URL, ni cookies, ni logs): vive en el
 * estado de quien abre el diálogo y se borra al cerrar. El contenido se desmonta al
 * cerrar, así "Copiado" tampoco se arrastra al próximo link.
 */
export function InviteLinkDialog({ link, onClose }: InviteLinkDialogProps) {
  return (
    <Dialog
      open={link !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {link === null ? null : <LinkContent link={link} onClose={onClose} />}
    </Dialog>
  );
}

function LinkContent({
  link,
  onClose,
}: {
  readonly link: InviteLink;
  readonly onClose: () => void;
}) {
  const inputId = useId();
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(link.url);
      setCopyFailed(false);
      setCopied(true);
    } catch {
      setCopied(false);
      setCopyFailed(true);
    }
  }

  return (
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Link de invitación</DialogTitle>
        <DialogDescription>
          {`Este link es una llave: mandáselo solo a ${link.personName}. Vence en 1 hora.`}
          {link.notice === undefined ? "" : ` ${link.notice}`}
        </DialogDescription>
      </DialogHeader>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={inputId}>Link para copiar</Label>
        <Input
          id={inputId}
          readOnly
          value={link.url}
          className="h-11 text-base md:text-sm"
          onFocus={(event) => event.currentTarget.select()}
        />
      </div>

      {copyFailed ? <ErrorNotice message={COPY_FAILED} /> : null}

      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          onClick={() => void copy()}
        >
          {copied ? "Copiado" : "Copiar"}
        </Button>
        <Button type="button" className="min-h-11" onClick={onClose}>
          Listo
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
