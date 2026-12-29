/**
 * Clases de un ítem de la barra inferior (los enlaces, "Más" y "Cuenta" las comparten).
 * `min-h-14` = 56 px: por encima de los 44 px mínimos para tocar con el dedo.
 */
export const BOTTOM_BAR_ITEM_CLASS =
  "flex min-h-14 min-w-14 flex-1 flex-col items-center justify-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground touch-manipulation outline-none hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-foreground aria-[current]:bg-accent aria-[current]:text-accent-foreground [&_svg]:size-5 [&_svg]:shrink-0";
