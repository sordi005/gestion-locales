"use client";

import { DownloadIcon } from "lucide-react";
import { useSyncExternalStore } from "react";

import { PRODUCT_NAME } from "@/shared/lib/brand";
import { Button } from "@/shared/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/shared/ui/dialog";

import { decideInstallHelp } from "../install-help";
import {
  getInstallPromptState,
  showInstallPrompt,
  subscribeInstallPrompt,
} from "../install-prompt-store";
import { isStandalone } from "../standalone";

const TEXT = {
  entry: "Instalar la app",
  title: `Instalar ${PRODUCT_NAME}`,
  description: "Queda como un ícono más y se abre sin la barra del navegador.",
  install: "Instalar",
  iosShare: "Tocá el botón “Compartir” del navegador.",
  iosAdd: "Elegí “Agregar a inicio” y confirmá.",
  manual:
    "Abrí el menú del navegador y buscá “Instalar app” o “Agregar a pantalla de inicio”.",
} as const;

/** En el servidor no se sabe el dispositivo: la entrada aparece al hidratar. */
const getServerSnapshot = () => null;

export function InstallAppMenuItem() {
  const state = useSyncExternalStore(
    subscribeInstallPrompt,
    getInstallPromptState,
    getServerSnapshot,
  );
  if (!state) return null;

  const help = decideInstallHelp({
    userAgent: navigator.userAgent,
    maxTouchPoints: navigator.maxTouchPoints ?? 0,
    isStandalone: state.installed || isStandalone(),
    hasNativePrompt: state.prompt !== null,
  });
  if (help === "installed") return null;

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="outline">
          <DownloadIcon aria-hidden="true" />
          {TEXT.entry}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader className="pr-8">
          <DialogTitle>{TEXT.title}</DialogTitle>
          <DialogDescription>{TEXT.description}</DialogDescription>
        </DialogHeader>
        {help === "native" ? (
          <Button
            type="button"
            className="h-11"
            onClick={() => void showInstallPrompt()}
          >
            {TEXT.install}
          </Button>
        ) : help === "ios" ? (
          <ol className="list-decimal space-y-2 pl-5 text-base">
            <li>{TEXT.iosShare}</li>
            <li>{TEXT.iosAdd}</li>
          </ol>
        ) : (
          <p className="text-base">{TEXT.manual}</p>
        )}
      </DialogContent>
    </Dialog>
  );
}
