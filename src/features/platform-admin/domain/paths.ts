// Rutas del área de organizaciones del admin. Módulo puro: sirve a las acciones
// (`revalidatePath`) y, después, a las páginas.

export const ORGANIZATIONS_PATH = "/admin/organizaciones";

/** Detalle concreto de una organización (el que se revalida al tocar su equipo). */
export function organizationDetailPath(organizationId: string): string {
  return `${ORGANIZATIONS_PATH}/${organizationId}`;
}
