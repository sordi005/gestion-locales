// Contrato de limpieza de datos locales al cerrar sesión (D10). En la PC
// compartida del mostrador, lo que una persona deja en el navegador (caché de
// IndexedDB, cola de ventas, carrito) no tiene que verlo la siguiente. Cada
// feature registra su tarea en `src/app/logout-cleanups.tsx`; el botón "Cerrar
// sesión" y la pantalla de ingreso llaman a `runLogoutCleanups(motivo)`.
//
// Antes de limpiar, el botón consulta los avisos (`registerLogoutWarning`): algo que
// se pierde al cerrar sesión, como una venta sin cobrar (C-19).
//
// Es código de cliente sin dependencias de Next ni de Supabase.

/**
 * Por qué se limpia:
 * - `logout`: la persona tocó "Cerrar sesión".
 * - `login-screen`: se abrió `/login`. La sesión pudo vencer o no poder verificarse:
 *   con este motivo una tarea NO borra nada que no se pueda reconstruir del servidor.
 */
export type LogoutReason = "logout" | "login-screen";

type CleanupTask = (reason: LogoutReason) => void | Promise<void>;

/** Qué se pierde, en castellano y sin datos de nadie; `null` si nada. */
type WarningCheck = () => string | null | Promise<string | null>;

/** Tope por tarea: una que se cuelga no puede trabar el cierre de sesión. */
const TASK_TIMEOUT_MS = 3_000;

/** Tope por aviso: la persona ya tocó el botón y está esperando. */
const WARNING_TIMEOUT_MS = 1_000;

const tasks = new Map<string, CleanupTask>();
const warnings = new Map<string, WarningCheck>();

/**
 * Registra una tarea de limpieza. Registrar otra vez el mismo nombre reemplaza
 * la anterior, así el recargado en caliente no la duplica.
 */
export function registerLogoutCleanup(name: string, task: CleanupTask): void {
  tasks.set(name, task);
}

function runWithTimeout(
  name: string,
  task: () => void | Promise<void>,
): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      console.error(
        `[logout] La limpieza "${name}" no terminó en ${TASK_TIMEOUT_MS / 1_000} segundos: se sigue sin esperarla.`,
      );
      resolve();
    }, TASK_TIMEOUT_MS);

    // `Promise.resolve().then(task)` también atrapa a la tarea que lanza al instante.
    Promise.resolve()
      .then(task)
      .catch((error: unknown) => {
        console.error(`[logout] La limpieza "${name}" falló.`, error);
      })
      .finally(() => {
        clearTimeout(timer);
        resolve();
      });
  });
}

/**
 * Corre todas las tareas registradas a la vez, cada una con su tope de tiempo.
 * Nunca rechaza: una tarea que falla o se cuelga se registra en la consola y no
 * frena a las demás ni al cierre de sesión. Las tareas siguen registradas.
 */
export async function runLogoutCleanups(reason: LogoutReason): Promise<void> {
  await Promise.all(
    [...tasks].map(([name, task]) => runWithTimeout(name, () => task(reason))),
  );
}

/**
 * Registra algo que el botón "Cerrar sesión" tiene que preguntar antes de limpiar.
 * Registrar otra vez el mismo nombre reemplaza al anterior.
 */
export function registerLogoutWarning(name: string, check: WarningCheck): void {
  warnings.set(name, check);
}

function checkWithTimeout(
  name: string,
  check: WarningCheck,
): Promise<string | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      console.error(`[logout] El aviso "${name}" no contestó a tiempo.`);
      resolve(null);
    }, WARNING_TIMEOUT_MS);

    Promise.resolve()
      .then(check)
      .then(resolve, () => {
        // Sin el error: podría traer datos de lo que se estaba por perder.
        console.error(`[logout] El aviso "${name}" falló.`);
        resolve(null);
      })
      .finally(() => clearTimeout(timer));
  });
}

/**
 * Lo que se pierde si se cierra la sesión ahora. Nunca rechaza y tarda a lo sumo 1
 * segundo: un aviso que falla o se cuelga no cuenta (no puede impedir cerrar sesión).
 */
export async function collectLogoutWarnings(): Promise<readonly string[]> {
  const results = await Promise.all(
    [...warnings].map(([name, check]) => checkWithTimeout(name, check)),
  );
  return results.filter((text) => text !== null);
}
