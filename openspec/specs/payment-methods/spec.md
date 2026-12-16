# payment-methods Specification

## Purpose
Define los medios de pago de cada comercio: los 7 que vienen por defecto, un solo efectivo siempre activo, el tipo que no se edita y quién los puede ver o cambiar.
## Requirements
### Requirement: Medios de pago por organización
La base SHALL tener `public.payment_methods` (`id`, `organization_id`, `name`, `kind`, `is_active`, `sort_order`, `requires_reference`, `created_at`, `created_by`). `kind` MUST ser uno de `cash`, `bank_transfer`, `qr_wallet`, `debit_card`, `credit_card`, `other`, los mismos valores que `PAYMENT_METHOD_KINDS` de `@/features/payments`. `name` MUST estar normalizado, tener de 1 a 60 caracteres y ser único por organización sin distinguir mayúsculas. `sort_order` MUST ser un entero mayor o igual a 1 y puede repetirse.

#### Scenario: Nombre repetido
- **WHEN** el `owner` crea un medio "mercado pago (qr)" y ya existe "Mercado Pago (QR)"
- **THEN** la inserción falla con `23505`

#### Scenario: Tipo desconocido
- **WHEN** se inserta un medio con `kind = 'crypto'`
- **THEN** la inserción falla por el CHECK

#### Scenario: La base y el dominio coinciden
- **WHEN** un test de Vitest compara los valores del CHECK de `kind` en las migraciones con `PAYMENT_METHOD_KINDS`
- **THEN** son los mismos

### Requirement: Medios por defecto de cada comercio
Al crear una organización por cualquier camino, la base SHALL crear, activos, sin referencia obligatoria y con `sort_order` de 1 a 7: Efectivo (`cash`), Transferencia/Alias (`bank_transfer`), Mercado Pago (QR) (`qr_wallet`), Débito (`debit_card`), Crédito (`credit_card`), Otro (`other`) y Fiado (libreta) (`other`). La migración MUST crear los mismos para las organizaciones existentes. La operación MUST ser idempotente y MUST NOT ser ejecutable desde la API.

#### Scenario: Alta de una organización
- **WHEN** el super-admin llama a `create_organization`
- **THEN** la organización queda con los 7 medios en ese orden

#### Scenario: Repetir el alta de medios
- **WHEN** se ejecuta otra vez la función sobre una organización que ya tiene medios
- **THEN** no se crea ninguno

#### Scenario: Función cerrada
- **WHEN** `anon`, `authenticated` o `service_role` intentan ejecutar la función
- **THEN** reciben `42501`

### Requirement: Un solo efectivo, siempre activo
Cada organización MUST tener un único medio `cash`, siempre activo (RN-PA-03). Se puede renombrar y reordenar, pero MUST NOT desactivarse ni exigir referencia.

#### Scenario: Desactivar el efectivo
- **WHEN** el `owner` pone `is_active = false` en el efectivo
- **THEN** la base lo rechaza con `23514`

#### Scenario: Segundo efectivo
- **WHEN** el `owner` crea otro medio `cash`, activo o inactivo
- **THEN** la base lo rechaza

#### Scenario: Renombrar el efectivo
- **WHEN** el `owner` lo renombra a "Contado"
- **THEN** el cambio se guarda

### Requirement: Acceso a los medios de pago
Los miembros activos de la organización y el super-admin SHALL poder leer los medios. Solo el `owner`, con la organización activa, SHALL crearlos y actualizar `name`, `is_active`, `sort_order` y `requires_reference`. `kind` MUST NOT ser editable desde la API y nadie de la API MUST tener `DELETE`.

#### Scenario: Empleado y encargado
- **WHEN** un `employee` o un `manager` intentan crear o renombrar un medio
- **THEN** no se crea ni cambia nada, y sí pueden leerlos

#### Scenario: Cambiar el tipo
- **WHEN** el `owner` intenta actualizar `kind`
- **THEN** recibe `42501`

#### Scenario: Otro comercio
- **WHEN** un `owner` de A intenta leer, crear o modificar medios de B (`tests.assert_cross_tenant_denied`)
- **THEN** ninguna operación cruza

