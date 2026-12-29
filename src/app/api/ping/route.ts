/**
 * "¿Hay conexión?": responde vacío, sin leer nada. La pantalla de caja lo usa antes de
 * refrescar (C-22); cualquier respuesta quiere decir que se llega al servidor.
 */
export function GET(): Response {
  return new Response(null, {
    status: 204,
    headers: { "Cache-Control": "no-store" },
  });
}
