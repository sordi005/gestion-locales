import { CloseView } from "@/features/cash/components";
import { getCloseScreen } from "@/features/cash/server";
import { requireLocationContext } from "@/features/tenancy/server";

/**
 * Contar y cerrar la caja (C-23). Llama a la guarda por su cuenta. Al navegador no cruza
 * ningún monto del turno, para ningún rol: el conteo es a ciegas (RN-CJ-08). No hace
 * `redirect` si ya no hay caja abierta: competiría con el paso al resumen (D7).
 */
export default async function CloseCashPage({
  params,
}: PageProps<"/l/[locationId]/caja/cerrar">) {
  const { locationId } = await params;
  const context = await requireLocationContext(locationId);

  return (
    <CloseView
      // Otro local es otro conteo.
      key={locationId}
      locationId={locationId}
      userId={context.user.id}
      screen={await getCloseScreen(context)}
    />
  );
}
