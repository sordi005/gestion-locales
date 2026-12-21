## MODIFIED Requirements

### Requirement: Límite de sesión olvidada en un solo lugar
La base SHALL exponer `private.cash_session_forgotten_after() returns interval`, que hoy devuelve `16 hours` (decisión del fundador del 2026-12-11, el mismo límite que el aviso de RN-CJ-14). `open_cash_session` y cualquier otro código que decida si una sesión está olvidada MUST usar esta función y no repetir el número. Como `private` no está expuesto a la API, la base SHALL exponer además `public.cash_session_is_forgotten(p_session_id uuid) returns boolean`, `security invoker`, `stable`, `set search_path = ''`, con `EXECUTE` para `authenticated` y `service_role` y sin `EXECUTE` para `anon`: `true` si la sesión está `open` y lleva más de ese límite, `false` si no, y NULL si no existe o quien llama no la ve. MUST usar el reloj de la base y la misma comparación que `open_cash_session`.

#### Scenario: Valor vigente
- **WHEN** un test llama `private.cash_session_forgotten_after()`
- **THEN** devuelve `16 hours`

#### Scenario: A los dos lados del límite
- **WHEN** el `employee` de L1 consulta `cash_session_is_forgotten` de una sesión abierta hace 15 horas y 59 minutos y de otra abierta hace 16 horas y 1 minuto
- **THEN** devuelve `false` y `true`, igual que `open_cash_session` responde CJ-E01 y CJ-E02

#### Scenario: Sesión cerrada o ajena
- **WHEN** se consulta una sesión `closed` de hace tres días y, como `owner` de B, una sesión abierta de A
- **THEN** la primera da `false` y la segunda NULL
