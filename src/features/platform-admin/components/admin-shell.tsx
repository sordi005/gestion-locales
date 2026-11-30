import type { ReactNode } from "react";

import { LogoutButton } from "@/features/auth/components";
import { PRODUCT_NAME } from "@/shared/lib/brand";

import { AdminNav } from "./admin-nav";

type AdminShellProps = {
  /** `profiles.full_name`, o el email si no hay nombre (RN-AU-03). */
  userName: string;
  children: ReactNode;
};

/**
 * Marco del área `/admin` (C-07, D2): independiente del marco de los comercios y
 * de su registro de secciones. Es un componente de servidor; solo el menú (la ruta
 * actual) y "Cerrar sesión" son componentes cliente chicos.
 *
 * - **Encabezado** (columna fija en PC, franja arriba en celular): el producto,
 *   "Super-admin", el menú, la persona y "Cerrar sesión".
 * - **`<main id="contenido">`**: el único de la pantalla. Las páginas del árbol
 *   (incluida la de C-64) no dibujan otro; el encabezado queda fuera, así que
 *   "Saltar al contenido" lo salta.
 */
export function AdminShell({ userName, children }: AdminShellProps) {
  return (
    <div className="flex min-h-svh flex-col md:flex-row">
      <header className="flex flex-col gap-3 border-b bg-background p-4 md:sticky md:top-0 md:h-svh md:w-64 md:shrink-0 md:border-r md:border-b-0">
        <div className="flex flex-col gap-1">
          <p
            translate="no"
            className="text-sm font-medium text-muted-foreground"
          >
            {PRODUCT_NAME}
          </p>
          <p className="text-base font-semibold">Super-admin</p>
        </div>
        <AdminNav />
        <div className="flex items-center justify-between gap-3 md:mt-auto md:flex-col md:items-stretch">
          <p className="text-sm font-medium break-words">{userName}</p>
          <LogoutButton />
        </div>
      </header>
      <main id="contenido" className="min-w-0 flex-1">
        {children}
      </main>
    </div>
  );
}
