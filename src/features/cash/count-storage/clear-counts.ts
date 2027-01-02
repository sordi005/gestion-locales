// El conteo guardado en la pestaña, para borrarlo (C-23, design D6). Se carga en TODAS
// las páginas por `../logout-cleanup.ts`: sin imports.

const PREFIX = "cash-close:";

const placePrefix = (userId: string, locationId: string) =>
  `${PREFIX}${userId}:${locationId}:`;

/** Por persona, local y sesión de caja: nadie recibe el conteo de otro. */
export const countKey = (
  userId: string,
  locationId: string,
  sessionId: string,
) => `${placePrefix(userId, locationId)}${sessionId}`;

function removeByPrefix(prefix: string, except?: string): void {
  try {
    const keys = Array.from({ length: sessionStorage.length }, (_, index) =>
      sessionStorage.key(index),
    );
    for (const key of keys) {
      if (key !== null && key.startsWith(prefix) && key !== except) {
        sessionStorage.removeItem(key);
      }
    }
  } catch {
    // Sin almacenamiento no hay nada guardado.
  }
}

/** Los conteos de esa persona en ese local, salvo el de la sesión `except`. */
export function removeCounts(
  userId: string,
  locationId: string,
  except?: string,
): void {
  removeByPrefix(
    placePrefix(userId, locationId),
    except === undefined ? undefined : countKey(userId, locationId, except),
  );
}

/**
 * `logout`: la persona tocó "Cerrar sesión". Con `login-screen` la sesión pudo vencerse
 * a mitad del conteo: no se toca, y otra persona no lo ve porque se guarda por persona.
 */
export function clearSavedCounts(reason: "logout" | "login-screen"): void {
  if (reason === "logout") removeByPrefix(PREFIX);
}
