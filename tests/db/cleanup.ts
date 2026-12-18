// Limpieza de los tests de carrera (C-17, D10). Sin dependencias de `pg` para
// poder probarla en `pnpm test` (tests/tooling/db-race-cleanup.test.ts).
//
// Lo que confirmó el test se borra como superusuario: la limpieza tiene que
// llegar SIEMPRE a `drop`, aunque el beforeEach se haya cortado a mitad (por
// ejemplo, si `connect()` falló y no hay observer ni pids) o un paso previo
// falle. Los errores no se esconden: se relanzan al final.

export type RaceResources<C, F> = {
  /** El fixture, si `createCashFixture` llegó a devolverlo. */
  fixture: F | undefined;
  /** Las conexiones que se llegaron a abrir, en orden. */
  clients: readonly C[];
  /** La conexión que mira y corta a las otras, si se abrió. */
  observer: C | undefined;
  /** Los pids de las conexiones que pueden quedar esperando. */
  pids: readonly number[];
};

export type RaceCleanupDeps<C, F> = {
  terminate: (observer: C, pids: readonly number[]) => Promise<void>;
  end: (client: C) => Promise<void>;
  drop: (fixture: F) => Promise<void>;
};

export async function releaseRaceResources<C, F>(
  resources: RaceResources<C, F>,
  deps: RaceCleanupDeps<C, F>,
): Promise<void> {
  const { fixture, clients, observer, pids } = resources;
  try {
    // Si una prueba falló con B esperando, cortar las conexiones libera todo.
    if (observer !== undefined && pids.length > 0) {
      await deps.terminate(observer, pids);
    }
  } finally {
    try {
      // Cerrar una conexión ya cortada puede fallar: no frena la limpieza.
      await Promise.allSettled(clients.map((client) => deps.end(client)));
    } finally {
      if (fixture !== undefined) {
        await deps.drop(fixture);
      }
    }
  }
}
