import type { ReactNode } from "react";

import { PRODUCT_NAME } from "@/shared/lib/brand";
import { BrandLogo, CepaSignature } from "@/shared/ui/brand-logo";

const TEXT = { tagline: "Ventas y caja para tu kiosco" } as const;

/**
 * Marco de las pantallas de autenticación (`/login`, `/recuperar-contrasena`,
 * `/actualizar-contrasena`, `/auth/confirm`, `/auth/sin-acceso`): el logo como
 * encabezado principal (el lector de pantalla lee `PRODUCT_NAME`), el contenido de la
 * pantalla y la firma de Cepa al pie.
 *
 * - **Celular:** una franja celeste arriba con el logo y el contenido debajo, sin
 *   centrar en vertical: centrado, el teclado taparía los campos.
 * - **PC (`md` y más):** fondo celeste y todo adentro de una tarjeta blanca.
 *
 * Dibuja el `<main id="contenido">` al que lleva "Saltar al contenido" (el layout raíz
 * ya no lo hace: cada marco tiene el suyo).
 */
export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <main
      id="contenido"
      className="flex flex-1 flex-col md:items-center md:justify-center md:bg-brand-soft md:py-12"
    >
      <div className="flex w-full flex-1 flex-col md:w-100 md:flex-none md:rounded-2xl md:bg-card md:px-8 md:py-10 md:shadow-sm">
        <div className="flex min-h-45 flex-col items-center justify-center gap-2 bg-brand-soft px-4 text-center md:min-h-0 md:bg-transparent md:px-0">
          <h1>
            <BrandLogo className="h-auto w-42.5" />
            <span translate="no" className="sr-only">
              {PRODUCT_NAME}
            </span>
          </h1>
          <p className="text-base text-brand-ink">{TEXT.tagline}</p>
        </div>
        <div className="mx-auto w-full max-w-sm px-4 pt-6 md:px-0 md:pt-8">
          {children}
        </div>
        <div className="mt-auto flex justify-center px-4 pt-8 pb-6 md:pb-0">
          <CepaSignature className="h-auto w-21.5" />
        </div>
      </div>
    </main>
  );
}
