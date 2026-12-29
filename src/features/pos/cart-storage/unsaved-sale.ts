// ¿Hay en ESTA página una venta que todavía no quedó guardada en el dispositivo
// (IndexedDB falla o está escribiendo)? El aviso de "Cerrar sesión" mira la base; sin
// esto no vería justo la venta que más fácil se pierde. Es un módulo aparte porque lo
// escribe la pantalla de venta y lo lee la entrada angosta de la limpieza.

export type UnsavedSale =
  /** Con productos, sin cobrar. */
  | "unpaid"
  /** Mandada y sin respuesta: puede estar registrada o no (C-20). */
  | "unconfirmed";

let unsaved: UnsavedSale | null = null;

export function setUnsavedSale(value: UnsavedSale | null): void {
  unsaved = value;
}

export function unsavedSale(): UnsavedSale | null {
  return unsaved;
}
