// ¿Hay en ESTA página una venta con productos que todavía no quedó guardada en el
// dispositivo (IndexedDB falla o está escribiendo)? El aviso de "Cerrar sesión" mira la
// base; sin esto no vería justo la venta que más fácil se pierde. Es un módulo aparte
// porque lo escribe la pantalla de venta y lo lee la entrada angosta de la limpieza.

let unsaved = false;

export function setUnsavedSale(value: boolean): void {
  unsaved = value;
}

export function hasUnsavedSale(): boolean {
  return unsaved;
}
