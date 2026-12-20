## MODIFIED Requirements

### Requirement: Cerrar sesión en el dispositivo actual con limpieza local
El botón "Cerrar sesión" SHALL primero ejecutar las tareas de limpieza de datos locales registradas y después llamar a una Server Action que cierra **solo la sesión de este dispositivo** (`signOut({ scope: "local" })`) y redirige a `/login`. La limpieza MUST exponerse como un contrato del cliente: `registerLogoutCleanup(name, task)` (registrar el mismo nombre reemplaza la tarea) y `runLogoutCleanups(reason)`, que le pasa a cada tarea el motivo (`"logout"` si la persona tocó "Cerrar sesión", `"login-screen"` si se abrió `/login`) y corre todas las tareas aunque alguna falle y con un tope de 3 segundos por tarea, sin bloquear el cierre. Las tareas se registran en un único punto de la capa `app` cargado en todas las páginas (lo usan C-11 y C-19; C-06 no guarda estado del local en el navegador y no registra ninguna), y la limpieza también corre al abrir `/login`, con motivo `"login-screen"`: una tarea MUST NOT borrar con ese motivo algo que no se pueda reconstruir desde el servidor, porque la sesión pudo vencer o no poder verificarse. El contrato SHALL incluir `registerLogoutWarning(name, check)`: antes de limpiar nada, el botón MUST consultar los avisos (con un tope de 1 segundo cada uno; uno que falla o se cuelga no cuenta) y, si hay alguno, mostrarlo y pedir confirmación; si la persona vuelve atrás, MUST NOT limpiar ni cerrar la sesión. Después de cerrar sesión, volver atrás con el navegador MUST NOT mostrar la pantalla de la persona anterior.

#### Scenario: Cerrar sesión
- **WHEN** alguien con sesión toca "Cerrar sesión" en el marco de la app
- **THEN** llega a `/login`, las cookies de sesión ya no están y abrir `/` lo vuelve a llevar a `/login`

#### Scenario: Atrás después de cerrar sesión
- **WHEN** en la PC del mostrador alguien cierra sesión desde el inicio de su local y toca "Atrás" en el navegador
- **THEN** termina en `/login` y no ve el nombre ni el local de la persona anterior

#### Scenario: Otro dispositivo sigue con sesión
- **WHEN** la misma persona tiene sesión en dos contextos de navegador y cierra sesión en uno
- **THEN** el otro sigue con sesión

#### Scenario: Una tarea de limpieza falla o se cuelga
- **WHEN** hay tres tareas registradas, una lanza un error y otra no termina nunca
- **THEN** `runLogoutCleanups(reason)` termina en a lo sumo unos 3 segundos, la tercera tarea corrió y el cierre de sesión sigue

#### Scenario: Registro repetido
- **WHEN** se registra dos veces una tarea con el mismo nombre
- **THEN** `runLogoutCleanups(reason)` la ejecuta una sola vez (la última registrada)

#### Scenario: Hay algo que se pierde
- **WHEN** una feature avisa que hay una venta sin cobrar y la persona toca "Cerrar sesión"
- **THEN** ve el aviso; si vuelve atrás sigue con sesión y sus datos, y si confirma se limpia y se cierra

#### Scenario: Nada que avisar
- **WHEN** ningún aviso devuelve texto, o el único registrado no contesta en 1 segundo
- **THEN** la sesión se cierra sin preguntar

#### Scenario: Motivo de la limpieza
- **WHEN** se toca "Cerrar sesión" y, por separado, se abre `/login` con la sesión vencida
- **THEN** las tareas reciben `"logout"` en el primer caso y `"login-screen"` en el segundo
