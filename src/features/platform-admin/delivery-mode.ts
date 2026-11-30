import { parseInviteDelivery, type InviteDelivery } from "@/shared/lib/env";

/**
 * Cómo llega la invitación en este entorno, para que el botón de "Invitar" diga lo
 * que va a pasar ("mandar email" o "generar link"). Lo lee la página en el
 * SERVIDOR (la variable `INVITE_DELIVERY` no tiene prefijo `NEXT_PUBLIC_`) y lo
 * pasa al formulario como dato. Vacía o ausente vale `email`. Si el valor es
 * inválido devuelve `null`: la pantalla no se rompe (el botón queda genérico) y
 * la acción de invitar falla cerrada por su cuenta, sin mandar nada. Nunca se
 * loguea el valor.
 */
export function readDeliveryMode(): InviteDelivery | null {
  try {
    return parseInviteDelivery({
      INVITE_DELIVERY: process.env.INVITE_DELIVERY,
    });
  } catch {
    return null;
  }
}
