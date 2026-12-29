"use client";

import { useEffect, useRef } from "react";
import type { ReactNode, RefObject } from "react";
import { cn } from "cn";

import { subscribeHidCapture } from "@/shared/lib/scanner/hid-capture";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/shared/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/dialog";

import { rejectionText } from "./messages";
import { useSale } from "./sale-context";

// Marco de las preguntas de la venta (C-19). Controles de 44 px: se usan con el dedo.

const TOUCH_SIZES =
  "max-h-[calc(100dvh-2rem)] overflow-y-auto [&_[data-slot=button]]:min-h-11 [&_[data-slot=input]]:h-11";

/**
 * Con una pregunta abierta el escáner está apagado. Sin esto, el lector USB
 * escribiría el código en el campo con foco y su `Enter` contestaría solo.
 */
function useReaderBurst(
  container: RefObject<HTMLElement | null>,
  onRead?: (raw: string) => void,
) {
  const latest = useRef(onRead);
  useEffect(() => {
    latest.current = onRead;
  });
  useEffect(
    () =>
      subscribeHidCapture({
        container: () => container.current,
        onRaw: (raw) => latest.current?.(raw),
      }),
    [container],
  );
}

/** El motivo por el que el carrito no aceptó la respuesta. */
export function Rejection() {
  const { notice } = useSale().state;
  return notice?.kind === "rejected" ? (
    <p role="alert" className="text-sm text-destructive">
      {rejectionText(notice.error)}
    </p>
  ) : null;
}

export function PromptDialog({
  title,
  description,
  onClose,
  onRead,
  keepOnOutsideTap = false,
  className,
  children,
}: {
  readonly title: string;
  readonly description?: ReactNode;
  readonly onClose: () => void;
  /** Qué hacer con una lectura del lector; sin esto, se descarta. */
  readonly onRead?: (raw: string) => void;
  /** Tocar afuera sin querer no puede tirar lo que se está cargando. */
  readonly keepOnOutsideTap?: boolean;
  readonly className?: string;
  readonly children: ReactNode;
}) {
  const content = useRef<HTMLDivElement>(null);
  useReaderBurst(content, onRead);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        ref={content}
        showCloseButton={false}
        className={cn(TOUCH_SIZES, className)}
        {...(description === undefined && { "aria-describedby": undefined })}
        onInteractOutside={(event) => {
          if (keepOnOutsideTap) event.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle className="break-words">{title}</DialogTitle>
          {description === undefined ? null : (
            <DialogDescription>{description}</DialogDescription>
          )}
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}

export function PromptAlert({
  title,
  description,
  onClose,
  initialFocus,
  children,
}: {
  readonly title: string;
  readonly description: string;
  readonly onClose: () => void;
  /** Sin esto, el foco arranca en el botón que no cambia nada. */
  readonly initialFocus?: RefObject<HTMLElement | null>;
  readonly children: ReactNode;
}) {
  const content = useRef<HTMLDivElement>(null);
  useReaderBurst(content);
  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <AlertDialogContent
        ref={content}
        className={TOUCH_SIZES}
        onOpenAutoFocus={(event) => {
          if (initialFocus === undefined) return;
          event.preventDefault();
          initialFocus.current?.focus();
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        {children}
      </AlertDialogContent>
    </AlertDialog>
  );
}
