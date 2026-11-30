import { OrganizationDetailView } from "@/features/platform-admin/components";
import {
  getOrganizationDetail,
  readDeliveryMode,
} from "@/features/platform-admin/server";
import { requirePlatformAdmin } from "@/features/tenancy/server";

/**
 * Detalle de una organización (C-07): sus datos, sus locales y su equipo. Solo el
 * super-admin: la guarda va PRIMERO y por su cuenta. El `orgId` se valida con Zod
 * adentro de la lectura: mal formado o inexistente es el 404 uniforme. El modo de
 * entrega de invitaciones (`INVITE_DELIVERY`) se lee acá, en el servidor, y baja
 * como dato al formulario. Sin `loading.tsx` en este árbol (el 404 tiene que salir
 * con estado 404) y sin `<main>` propio: el único es el de `AdminShell`.
 */
export default async function OrganizationDetailPage({
  params,
}: PageProps<"/admin/organizaciones/[orgId]">) {
  await requirePlatformAdmin();
  const { orgId } = await params;
  const detail = await getOrganizationDetail(orgId);

  return (
    <OrganizationDetailView detail={detail} deliveryMode={readDeliveryMode()} />
  );
}
