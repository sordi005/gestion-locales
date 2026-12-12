"use client";

import { Loader2Icon } from "lucide-react";
import { useLinkStatus } from "next/link";
import type { ReactNode } from "react";

type LinkPendingIconProps = {
  /** El ícono del enlace en reposo (decorativo: lleva `aria-hidden`). */
  icon: ReactNode;
};

/**
 * Ícono de un `<Link>` que avisa que la navegación está en curso. Va SIEMPRE dentro
 * del `<Link>` (`useLinkStatus` lee el estado del enlace que lo contiene).
 *
 * Para qué: una página dinámica sin `loading.tsx` (como las de `/admin`, que no lo
 * llevan para que el 404 salga con su estado) no se precarga, así que el clic espera
 * la respuesta del servidor sin cambiar nada en pantalla. En staging, con la función
 * de Vercel en frío, eso se veía como un botón que "no responde" (bug del
 * 2026-12-10). Mientras espera, el ícono se cambia por una ruedita del mismo tamaño
 * (sin saltos de diseño) y el nombre accesible empieza con "Abriendo…".
 */
export function LinkPendingIcon({ icon }: LinkPendingIconProps) {
  const { pending } = useLinkStatus();

  if (!pending) {
    return icon;
  }

  return (
    <>
      <Loader2Icon
        data-slot="link-pending"
        aria-hidden="true"
        className="size-4 animate-spin motion-reduce:animate-none"
      />
      <span className="sr-only">Abriendo…</span>{" "}
    </>
  );
}
