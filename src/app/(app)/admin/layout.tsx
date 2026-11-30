import type { ReactNode } from "react";

import { AdminShell } from "@/features/platform-admin/components";
import { requirePlatformAdmin } from "@/features/tenancy/server";

/**
 * Marco de todo lo que cuelga de `/admin` (C-07, D2): solo el super-admin; cualquier
 * otra persona recibe el 404 uniforme y sin sesión va a `/login`. Al marco le pasa
 * solo el nombre a mostrar. OJO: el layout no reemplaza a la guarda de cada página
 * (Next puede no volver a renderizarlo en una navegación del cliente), y en este
 * segmento NO va un `loading.tsx`: con streaming, un `notFound()` lanzado después
 * del primer byte responde 200 en vez de 404 (lo vigila
 * `tests/tooling/no-loading-in-location-segment.test.ts`).
 */
export default async function AdminLayout({
  children,
}: {
  children: ReactNode;
}) {
  const user = await requirePlatformAdmin();

  return <AdminShell userName={user.displayName}>{children}</AdminShell>;
}
