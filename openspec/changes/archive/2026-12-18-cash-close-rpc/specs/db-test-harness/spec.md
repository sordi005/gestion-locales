## ADDED Requirements

### Requirement: Pruebas de concurrencia con dos conexiones
El repo SHALL tener pruebas de Vitest en `tests/db/` que abren dos conexiones reales a la base local para verificar esperas entre transacciones, con configuración propia y el script `test:db:race`. `pnpm test` y `pnpm check` MUST NOT correrlas ni requerir Docker. Cada prueba MUST comprobar con `pg_blocking_pids` que la segunda conexión está esperando a la primera antes de confirmar, sin esperas de tiempo fijo, y MUST fallar con un mensaje claro si la espera no aparece dentro de un límite. El arnés MUST negarse a conectarse a un host que no sea `127.0.0.1` o `localhost`. Los datos confirmados por una prueba MUST borrarse al terminar, también si falla.

#### Scenario: Carrera detectada
- **WHEN** se reemplaza `private.lock_open_session` por una versión que lee el estado sin bloquear y se corre `test:db:race`
- **THEN** fallan las pruebas de movimiento y de anulación contra un cierre en curso

#### Scenario: Base limpia después de correr
- **WHEN** se corre `test:db:race` y después `pnpm test:db`, dos veces seguidas, sin `supabase db reset`
- **THEN** todas las corridas pasan

#### Scenario: Host remoto
- **WHEN** se configura el arnés con la dirección de una base remota
- **THEN** falla antes de conectarse

### Requirement: Pruebas de concurrencia en el CI
El job `db` SHALL correr `test:db:race` después de los tests pgTAP, sin cambiar el nombre del job ni permitir que falle en silencio. El test de tooling del workflow MUST fallar si ese paso falta o declara `continue-on-error`.

#### Scenario: Carrera reabierta en un PR
- **WHEN** un PR quita el bloqueo de la sesión en el cierre o en los movimientos
- **THEN** el job `db` queda en rojo

#### Scenario: Paso verificado por test
- **WHEN** se ejecuta `pnpm test`
- **THEN** el test de tooling comprueba que el paso existe en el job `db`, después de pgTAP
