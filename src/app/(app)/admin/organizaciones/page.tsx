import { PlusIcon } from "lucide-react";
import Link from "next/link";

import { ORGANIZATIONS_PATH } from "@/features/platform-admin";
import { OrganizationsList } from "@/features/platform-admin/components";
import { listOrganizations } from "@/features/platform-admin/server";
import { requirePlatformAdmin } from "@/features/tenancy/server";
import { Button } from "@/shared/ui/button";
import { LinkPendingIcon } from "@/shared/ui/link-pending-icon";

/**
 * Listado de organizaciones (C-07): solo el super-admin. Llama a la guarda por su
 * cuenta y PRIMERO (el layout no alcanza: Next puede no volver a renderizarlo en
 * una navegación del cliente). Lee con la sesión del admin. Sin `loading.tsx` en
 * este árbol (el `notFound()` de la guarda tiene que salir con estado 404) y sin
 * `<main>` propio: el único es el de `AdminShell`.
 *
 * "Nueva organización" lleva `LinkPendingIcon`: sin `loading.tsx` la pantalla nueva
 * no se precarga y el clic espera al servidor; el "+" pasa a ruedita mientras tanto
 * (antes el botón parecía no responder en staging).
 */
export default async function OrganizationsPage() {
  await requirePlatformAdmin();
  const organizations = await listOrganizations();

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 p-4 md:p-6">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <h1 className="text-xl font-semibold">Organizaciones</h1>
        <Button asChild size="lg" className="min-h-11">
          <Link href={`${ORGANIZATIONS_PATH}/nueva`}>
            <LinkPendingIcon icon={<PlusIcon aria-hidden="true" />} />
            Nueva organización
          </Link>
        </Button>
      </div>
      <OrganizationsList organizations={organizations} />
    </div>
  );
}
