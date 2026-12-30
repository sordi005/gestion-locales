import "server-only";

import { z } from "zod";

import { PAYMENT_METHOD_KINDS } from "@/features/payments";
import type { LocationContext } from "@/features/tenancy";
import { createClient } from "@/shared/db/server";
import { formatLocalDateTime } from "@/shared/lib/dates";
import type { Cents } from "@/shared/lib/money";

import type { CashBreakdown, CountDetail } from "./domain/cash";
import { canSeeCloseSummary } from "./domain/close";
import { cashMomentLabel, movementViews } from "./domain/live-cash";
import type { MovementView } from "./domain/live-cash";
import {
  breakdownSchema,
  movementInputs,
  numericSchema,
  read,
  readActiveRegisterId,
  readLastClose,
  readMovements,
  readNameOf,
  readRegisterSession,
  readTimeZone,
} from "./queries";
import type { ServerClient } from "./queries";

// Lecturas del cierre (C-23). Antes de cerrar no se consulta ningún monto, para ningún
// rol: el conteo es a ciegas (RN-CJ-08). Después, todo sale de lo congelado.

// --- Contar y cerrar ----------------------------------------------------------

export type CloseScreen =
  | { readonly status: "suspended" }
  | {
      readonly status: "no_session";
      /** El último cierre contado, si la persona puede ver su resumen. */
      readonly summarySessionId: string | null;
    }
  | {
      readonly status: "open";
      readonly sessionId: string;
      /** Los medios que se pueden comparar, sin lo que registró el sistema. */
      readonly methods: ReadonlyArray<{
        readonly id: string;
        readonly name: string;
      }>;
    };

/** Lo mismo que acepta la base: no efectivo, y activo o con cobros en la sesión. */
async function readDeclarableMethods(
  client: ServerClient,
  organizationId: string,
  sessionId: string,
) {
  const [methods, collected] = await Promise.all([
    client
      .from("payment_methods")
      .select("id, name, kind, is_active")
      .eq("organization_id", organizationId)
      .order("sort_order", { ascending: true })
      .order("id", { ascending: true }),
    client
      .from("cash_session_live_method_totals")
      .select("payment_method_id")
      .eq("cash_session_id", sessionId),
  ]);
  const withPayments = new Set(
    read(
      "cash_session_live_method_totals",
      z.array(z.object({ payment_method_id: z.string() })),
      collected,
    ).map((row) => row.payment_method_id),
  );
  return read(
    "payment_methods",
    z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        kind: z.enum(PAYMENT_METHOD_KINDS),
        is_active: z.boolean(),
      }),
    ),
    methods,
  )
    .filter(
      (method) =>
        method.kind !== "cash" &&
        (method.is_active || withPayments.has(method.id)),
    )
    .map(({ id, name }) => ({ id, name }));
}

/** Lo que recibe `/l/[locationId]/caja/cerrar`: ningún monto, para ningún rol. */
export async function getCloseScreen(
  context: LocationContext,
): Promise<CloseScreen> {
  const { organization, location } = context;
  if (!organization.writable) return { status: "suspended" };

  const client = await createClient();
  const registerId = await readActiveRegisterId(client, {
    organizationId: organization.id,
    locationId: location.id,
  });
  if (registerId === null) {
    return { status: "no_session", summarySessionId: null };
  }
  const session = await readRegisterSession(client, registerId);
  if (session === null) {
    const lastClose = await readLastClose(client, context, registerId, {
      now: new Date(),
      timeZone: await readTimeZone(client, location.id),
    });
    return {
      status: "no_session",
      summarySessionId: lastClose?.summarySessionId ?? null,
    };
  }
  return {
    status: "open",
    sessionId: session.id,
    methods: await readDeclarableMethods(client, organization.id, session.id),
  };
}

/** La sesión en ese local, para saber si se puede cerrar y quién la cerró, o `null`. */
export async function readSessionState(
  client: ServerClient,
  locationId: string,
  sessionId: string,
): Promise<{
  readonly status: "open" | "closed";
  readonly closedBy: string | null;
  readonly countedCents: Cents | null;
} | null> {
  const row = read(
    "cash_sessions",
    z
      .object({
        status: z.enum(["open", "closed"]),
        closed_by: z.string().nullable(),
        counted_cash: numericSchema.nullable(),
      })
      .nullable(),
    await client
      .from("cash_sessions")
      .select("status, closed_by, counted_cash")
      .eq("id", sessionId)
      .eq("location_id", locationId)
      .maybeSingle(),
  );
  return row === null
    ? null
    : {
        status: row.status,
        closedBy: row.closed_by,
        countedCents: row.counted_cash,
      };
}

// --- El resumen ---------------------------------------------------------------

export type CloseSummary = {
  readonly sessionId: string;
  readonly openedAtLabel: string;
  /** `null`: la persona no puede ver ese perfil. */
  readonly openedByName: string | null;
  readonly closedAtLabel: string;
  /** Con la fecha entera: en un papel, "hoy" no dice nada. */
  readonly closedAtDate: string;
  readonly closedByName: string | null;
  readonly openingFloatCents: Cents;
  readonly breakdown: CashBreakdown;
  readonly countedCents: Cents;
  readonly differenceCents: Cents;
  readonly note: string | null;
  readonly countDetail: CountDetail | null;
  readonly sales: {
    readonly completedCount: number;
    readonly completedCents: Cents;
    readonly voidedCount: number;
    readonly voidedCents: Cents;
  };
  /** Con cobros o con un monto declarado. El efectivo, primero. */
  readonly methods: ReadonlyArray<{
    readonly id: string;
    readonly name: string;
    readonly systemCents: Cents;
    readonly declaredCents: Cents | null;
    readonly differenceCents: Cents | null;
  }>;
  readonly movements: readonly MovementView[];
};

const quantitySchema = z.number().int().min(0);

const closedSessionSchema = z.object({
  id: z.string(),
  opened_at: z.string(),
  opened_by: z.string().nullable(),
  opening_float: numericSchema,
  closed_at: z.string(),
  closed_by: z.string().nullable(),
  counted_cash: numericSchema,
  cash_difference: numericSchema,
  difference_note: z.string().nullable(),
  count_detail: z
    .object({
      denominations: z.array(
        z
          .object({ value: numericSchema, quantity: quantitySchema })
          .transform(({ value, quantity }) => ({
            valueCents: value,
            quantity,
          })),
      ),
      loose: numericSchema.optional(),
    })
    .transform(({ denominations, loose }): CountDetail => ({
      denominations,
      ...(loose !== undefined && { looseCents: loose }),
    }))
    .nullable(),
  closing_snapshot: z.object({
    breakdown: breakdownSchema,
    sales: z.object({
      completed_count: quantitySchema,
      completed_total: numericSchema,
      voided_count: quantitySchema,
      voided_total: numericSchema,
    }),
  }),
});

async function readFrozenMethods(client: ServerClient, sessionId: string) {
  const rows = read(
    "cash_session_method_totals",
    z.array(
      z.object({
        payment_method_id: z.string(),
        method_kind: z.enum(PAYMENT_METHOD_KINDS),
        method_name: z.string(),
        system_amount: numericSchema,
        payments_count: quantitySchema,
        declared_amount: numericSchema.nullable(),
        difference: numericSchema.nullable(),
      }),
    ),
    await client
      .from("cash_session_method_totals")
      .select(
        "payment_method_id, method_kind, method_name, system_amount, payments_count, declared_amount, difference",
      )
      .eq("cash_session_id", sessionId)
      .order("method_name", { ascending: true }),
  ).filter((row) => row.payments_count > 0 || row.declared_amount !== null);
  const isCash = (row: (typeof rows)[number]) => row.method_kind === "cash";
  return [...rows.filter(isCash), ...rows.filter((row) => !isCash(row))].map(
    (row) => ({
      id: row.payment_method_id,
      name: row.method_name,
      systemCents: row.system_amount,
      declaredCents: row.declared_amount,
      differenceCents: row.difference,
    }),
  );
}

/**
 * El cierre contado de una sesión del local, tal como quedó congelado. `null` si no
 * existe, sigue abierta, es de otro local o la persona no puede verlo: la página
 * contesta lo mismo en todos los casos.
 */
export async function getCashCloseSummary(
  { organization, location, role, user }: LocationContext,
  sessionId: string,
): Promise<CloseSummary | null> {
  if (!z.guid().safeParse(sessionId).success) return null;
  const client = await createClient();
  const session = read(
    "cash_sessions",
    closedSessionSchema.nullable(),
    await client
      .from("cash_sessions")
      .select(
        "id, opened_at, opened_by, opening_float, closed_at, closed_by, counted_cash, cash_difference, difference_note, count_detail, closing_snapshot",
      )
      .eq("id", sessionId)
      .eq("organization_id", organization.id)
      .eq("location_id", location.id)
      .eq("status", "closed")
      .eq("close_kind", "counted")
      .maybeSingle(),
  );
  if (
    session === null ||
    !canSeeCloseSummary({ role, userId: user.id, closedBy: session.closed_by })
  ) {
    return null;
  }

  const [timeZone, methods, movements] = await Promise.all([
    readTimeZone(client, location.id),
    readFrozenMethods(client, session.id),
    readMovements(client, session.id),
  ]);
  const nameOf = await readNameOf(
    client,
    [session.opened_by, session.closed_by],
    movements,
  );
  const now = new Date();
  const label = (instant: string) =>
    cashMomentLabel(new Date(instant), now, timeZone);
  const { breakdown, sales } = session.closing_snapshot;

  return {
    sessionId: session.id,
    openedAtLabel: label(session.opened_at),
    openedByName: nameOf(session.opened_by),
    closedAtLabel: label(session.closed_at),
    closedAtDate: formatLocalDateTime(new Date(session.closed_at), timeZone),
    closedByName: nameOf(session.closed_by),
    openingFloatCents: session.opening_float,
    breakdown,
    countedCents: session.counted_cash,
    differenceCents: session.cash_difference,
    note: session.difference_note,
    countDetail: session.count_detail,
    sales: {
      completedCount: sales.completed_count,
      completedCents: sales.completed_total,
      voidedCount: sales.voided_count,
      voidedCents: sales.voided_total,
    },
    methods,
    movements: movementViews(movementInputs(movements, nameOf), now, timeZone),
  };
}
