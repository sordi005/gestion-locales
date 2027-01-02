import { cashOpenHref } from "@/features/cash";
import { SaleEntry } from "@/features/pos/components";
import { getSaleAvailability } from "@/features/pos/server";
import { SECTIONS, visibleSections } from "@/features/tenancy";
import { requireLocationContext } from "@/features/tenancy/server";

/**
 * Vender (C-19). Llama a la guarda por su cuenta y no confía en el layout. Al cliente
 * cruzan solo ids, la hora de apertura de la caja, la zona horaria y los medios de pago
 * activos: ni montos de la caja ni el contexto entero. Sin `loading.tsx` en el segmento (ver el layout).
 */
export default async function SellPage({
  params,
}: PageProps<"/l/[locationId]/vender">) {
  const { locationId } = await params;
  const context = await requireLocationContext(locationId);
  const canOpenCash = visibleSections(context.role, {
    registry: SECTIONS,
  }).some(({ key }) => key === "caja");

  return (
    <SaleEntry
      scope={{
        userId: context.user.id,
        organizationId: context.organization.id,
        locationId: context.location.id,
      }}
      availability={await getSaleAvailability(context)}
      openCashHref={
        canOpenCash
          ? cashOpenHref(context.location.id, { returnTo: "vender" })
          : null
      }
    />
  );
}
