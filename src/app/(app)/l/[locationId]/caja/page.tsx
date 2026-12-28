import { parseReturnTo } from "@/features/cash";
import { CashView } from "@/features/cash/components";
import { getCashScreen } from "@/features/cash/server";
import { SECTIONS, sectionHref, visibleSections } from "@/features/tenancy";
import type { LocationContext } from "@/features/tenancy";
import { requireLocationContext } from "@/features/tenancy/server";

/** La pantalla de venta, o `null` mientras no esté construida (C-19). */
function sellHrefFor({
  role,
  location,
  organization,
}: LocationContext): string | null {
  const sell = visibleSections(role, { registry: SECTIONS }).find(
    ({ key }) => key === "vender",
  );
  return sell === undefined
    ? null
    : sectionHref(sell, {
        locationId: location.id,
        organizationId: organization.id,
      });
}

/**
 * Caja del local (C-22): abrirla, verla en vivo y cargar movimientos. Llama a la guarda
 * por su cuenta y no confía en el layout. Al cliente cruza solo lo que `getCashScreen`
 * arma para el rol: al `employee` no le llega el efectivo (RN-CJ-10). Sin `loading.tsx`
 * en el segmento (ver el layout).
 */
export default async function CashPage({
  params,
  searchParams,
}: PageProps<"/l/[locationId]/caja">) {
  const { locationId } = await params;
  const context = await requireLocationContext(locationId);
  const [{ volver }, screen] = await Promise.all([
    searchParams,
    getCashScreen(context),
  ]);

  return (
    <CashView
      locationId={locationId}
      screen={screen}
      returnTo={parseReturnTo(volver)}
      sellHref={sellHrefFor(context)}
    />
  );
}
