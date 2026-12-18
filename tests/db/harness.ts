// Arnés de pruebas de concurrencia con dos conexiones reales (C-17, D10). pgTAP
// corre cada archivo en una sola conexión y no puede probar que una transacción
// ESPERA a otra; acá sí: la conexión A hace su parte sin confirmar, la B arranca
// la suya, una tercera mira `pg_blocking_pids` hasta ver que B espera a A (sin
// `sleep`, que da tests que fallan a veces) y recién ahí A confirma.
//
// Cada prueba arma su propio comercio con un nombre único, CONFIRMA los datos
// (si no, la otra conexión no los ve) y los borra al final, también si falla.
// C-16 reutiliza este arnés para la numeración de ventas bajo concurrencia.

import { randomUUID } from "node:crypto";

import { Client } from "pg";

import { localDatabaseUrl, withUser } from "./local-guard";

const DB_URL = localDatabaseUrl(process.env);
// Superusuario del Supabase local: el único que puede borrar la auditoría
// (append-only) con `session_replication_role = replica`.
const ADMIN_URL = withUser(DB_URL, "supabase_admin", "postgres");

/** Cuánto se espera a que aparezca la espera antes de dar la prueba por fallida. */
export const BLOCK_TIMEOUT_MS = 5_000;

export async function connect(url: string = DB_URL): Promise<Client> {
  const client = new Client({
    connectionString: url,
    application_name: "vendi-db-race",
  });
  // La limpieza corta con pg_terminate_backend las conexiones que quedaron
  // esperando: ese corte (57P01) es esperado y no tiene que tirar el proceso.
  client.on("error", () => undefined);
  await client.connect();
  return client;
}

export async function backendPid(client: Client): Promise<number> {
  const { rows } = await client.query<{ pid: number }>(
    "select pg_backend_pid() as pid",
  );
  const row = rows[0];
  if (row === undefined) {
    throw new Error("No se pudo leer el pid de la conexión");
  }
  return row.pid;
}

/**
 * Abre una transacción con la identidad de un usuario, como la usa la API:
 * rol `authenticated` y los claims del JWT (`auth.uid()` los lee de ahí).
 */
export async function beginAs(client: Client, userId: string): Promise<void> {
  await client.query("begin");
  await actAs(client, userId);
}

/** Pasa la transacción abierta a la identidad de un usuario (ver `beginAs`). */
export async function actAs(client: Client, userId: string): Promise<void> {
  await client.query("set local role authenticated");
  await client.query("select set_config('request.jwt.claims', $1, true)", [
    JSON.stringify({ sub: userId, role: "authenticated" }),
  ]);
}

/** Abre una transacción como `postgres` (sin RLS; corren los triggers). */
export async function beginAsPostgres(client: Client): Promise<void> {
  await client.query("begin");
}

/**
 * Espera hasta que la conexión `blockedPid` esté bloqueada por `blockerPid`.
 * Falla con un mensaje claro si no pasa en BLOCK_TIMEOUT_MS: eso quiere decir
 * que la segunda operación NO esperó a la primera (la carrera está abierta).
 */
export async function waitUntilBlockedBy(
  observer: Client,
  blockedPid: number,
  blockerPid: number,
  what: string,
): Promise<void> {
  const deadline = Date.now() + BLOCK_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const { rows } = await observer.query<{ blocked: boolean }>(
      "select $2::int = any(pg_blocking_pids($1::int)) as blocked",
      [blockedPid, blockerPid],
    );
    if (rows[0]?.blocked === true) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(
    `${what}: la segunda conexión no esperó a la primera en ${BLOCK_TIMEOUT_MS} ms (la carrera está abierta)`,
  );
}

export type PgErrorShape = {
  code: string | undefined;
  hint: string | undefined;
  detail: string | undefined;
};

/** Resultado de una consulta que puede fallar: el error de Postgres o el valor. */
export async function settle<T>(
  promise: Promise<T>,
): Promise<{ ok: true; value: T } | { ok: false; error: PgErrorShape }> {
  try {
    return { ok: true, value: await promise };
  } catch (error: unknown) {
    if (typeof error === "object" && error !== null) {
      const e = error as { code?: unknown; hint?: unknown; detail?: unknown };
      return {
        ok: false,
        error: {
          code: typeof e.code === "string" ? e.code : undefined,
          hint: typeof e.hint === "string" ? e.hint : undefined,
          detail: typeof e.detail === "string" ? e.detail : undefined,
        },
      };
    }
    throw error;
  }
}

export type CashFixture = {
  readonly organizationId: string;
  readonly locationId: string;
  readonly registerId: string;
  readonly sessionId: string;
  readonly ownerId: string;
  readonly managerId: string;
  readonly employeeId: string;
  readonly cashMethodId: string;
  readonly openingFloat: number;
};

/**
 * Comercio de prueba con un local, su "Caja 1" (la crea el trigger del alta),
 * owner, manager y employee asignados al local y una sesión abierta por el
 * employee. Todo CONFIRMADO, con INSERT comunes como `postgres`.
 */
export async function createCashFixture(
  openingFloat = 10_000,
): Promise<CashFixture> {
  const client = await connect();
  const tag = `race-${randomUUID().slice(0, 8)}`;
  try {
    await client.query("begin");
    const org = await client.query<{ id: string }>(
      "insert into public.organizations (name, slug) values ($1, $1) returning id",
      [tag],
    );
    const organizationId = org.rows[0]?.id ?? "";
    const loc = await client.query<{ id: string }>(
      "insert into public.locations (organization_id, name) values ($1, 'Local') returning id",
      [organizationId],
    );
    const locationId = loc.rows[0]?.id ?? "";

    const users: Record<"owner" | "manager" | "employee", string> = {
      owner: "",
      manager: "",
      employee: "",
    };
    for (const role of ["owner", "manager", "employee"] as const) {
      const user = await client.query<{ id: string }>(
        `insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data,
                                 email_confirmed_at, created_at, updated_at)
         values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
                 $1, '{}', jsonb_build_object('full_name', $2::text), now(), now(), now())
         returning id`,
        [`${tag}-${role}@test.local`, `${role} ${tag}`],
      );
      const userId = user.rows[0]?.id ?? "";
      users[role] = userId;
      const membership = await client.query<{ id: string }>(
        "insert into public.memberships (organization_id, user_id, role) values ($1, $2, $3) returning id",
        [organizationId, userId, role],
      );
      if (role !== "owner") {
        await client.query(
          "insert into public.membership_locations (membership_id, location_id, organization_id) values ($1, $2, $3)",
          [membership.rows[0]?.id, locationId, organizationId],
        );
      }
    }

    const register = await client.query<{ id: string }>(
      "select id from public.cash_registers where location_id = $1 and name = 'Caja 1'",
      [locationId],
    );
    const registerId = register.rows[0]?.id ?? "";
    const session = await client.query<{ id: string }>(
      `insert into public.cash_sessions (organization_id, location_id, register_id, opening_float, opened_by)
       values ($1, $2, $3, $4, $5) returning id`,
      [organizationId, locationId, registerId, openingFloat, users.employee],
    );
    const method = await client.query<{ id: string }>(
      "select id from public.payment_methods where organization_id = $1 and kind = 'cash'",
      [organizationId],
    );
    await client.query("commit");

    return {
      organizationId,
      locationId,
      registerId,
      sessionId: session.rows[0]?.id ?? "",
      ownerId: users.owner,
      managerId: users.manager,
      employeeId: users.employee,
      cashMethodId: method.rows[0]?.id ?? "",
      openingFloat,
    };
  } catch (error: unknown) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }
}

/**
 * Borra TODO lo del comercio de prueba (cada tabla de `public` con
 * `organization_id`, el comercio y sus usuarios), aunque la prueba haya fallado.
 * Como superusuario local y con `session_replication_role = replica`: así no
 * corren los triggers que hacen la auditoría append-only ni los de las FKs.
 */
export async function dropCashFixture(fixture: CashFixture): Promise<void> {
  const admin = await connect(ADMIN_URL);
  try {
    await admin.query("begin");
    await admin.query("set local session_replication_role = replica");
    const users = await admin.query<{ user_id: string }>(
      "select user_id from public.memberships where organization_id = $1",
      [fixture.organizationId],
    );
    const tables = await admin.query<{ table_name: string }>(
      `select c.table_name
         from information_schema.columns c
         join information_schema.tables t
           on t.table_schema = c.table_schema and t.table_name = c.table_name and t.table_type = 'BASE TABLE'
        where c.table_schema = 'public' and c.column_name = 'organization_id'`,
    );
    for (const { table_name } of tables.rows) {
      await admin.query(
        `delete from public."${table_name.replaceAll('"', '""')}" where organization_id = $1`,
        [fixture.organizationId],
      );
    }
    await admin.query("delete from public.organizations where id = $1", [
      fixture.organizationId,
    ]);
    const userIds = users.rows.map((u) => u.user_id);
    await admin.query(
      "delete from public.profiles where id = any($1::uuid[])",
      [userIds],
    );
    await admin.query("delete from auth.users where id = any($1::uuid[])", [
      userIds,
    ]);
    await admin.query("commit");
  } catch (error: unknown) {
    await admin.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    await admin.end();
  }
}

/** Corta las conexiones de la prueba (por si quedaron esperando tras un fallo). */
export async function terminate(
  observer: Client,
  pids: readonly number[],
): Promise<void> {
  await observer.query(
    "select pg_terminate_backend(pid) from unnest($1::int[]) as pid",
    [pids],
  );
}

/**
 * Venta en efectivo de `amount` (una línea manual y un pago exacto) en la sesión,
 * con INSERT comunes en la transacción abierta del cliente: el trigger de la
 * venta toma la sesión con FOR SHARE. `saleId` permite armar la misma venta que
 * va a reintentar `register_sale` (C-16).
 */
export async function insertCashSale(
  client: Client,
  fixture: CashFixture,
  amount: number,
  saleId: string = randomUUID(),
): Promise<string> {
  await client.query(
    `insert into public.sales (id, organization_id, location_id, cash_session_id, sold_at, total, created_by)
     values ($1, $2, $3, $4, now(), $5, $6)`,
    [
      saleId,
      fixture.organizationId,
      fixture.locationId,
      fixture.sessionId,
      amount,
      fixture.employeeId,
    ],
  );
  await client.query(
    `insert into public.sale_items (organization_id, location_id, sale_id, line_no, item_type, description,
                                    quantity, unit_price, cost_basis)
     values ($1, $2, $3, 1, 'manual', 'Ítem de prueba', 1, $4, 'none')`,
    [fixture.organizationId, fixture.locationId, saleId, amount],
  );
  await client.query(
    `insert into public.payments (organization_id, location_id, sale_id, cash_session_id, payment_method_id,
                                  method_kind, amount, cash_received, created_by)
     values ($1, $2, $3, $4, $5, 'cash', $6, $6, $7)`,
    [
      fixture.organizationId,
      fixture.locationId,
      saleId,
      fixture.sessionId,
      fixture.cashMethodId,
      amount,
      fixture.employeeId,
    ],
  );
  return saleId;
}
