import "server-only";

import { z } from "zod";

import { PAYMENT_METHOD_KINDS } from "@/features/payments";
import type { PaymentMethod } from "@/features/payments";
import type { createClient } from "@/shared/db/server";

type ServerClient = Awaited<ReturnType<typeof createClient>>;

const paymentMethodRowsSchema = z.array(
  z.object({
    id: z.string(),
    name: z.string(),
    kind: z.enum(PAYMENT_METHOD_KINDS),
    requires_reference: z.boolean(),
    sort_order: z.number(),
    is_active: z.boolean(),
  }),
);

/**
 * Los medios de pago del comercio, también los inactivos, con la sesión de la persona
 * (RLS). Lanza si la lectura falla o la respuesta no tiene la forma esperada.
 */
export async function readPaymentMethods(
  client: ServerClient,
  organizationId: string,
): Promise<readonly PaymentMethod[]> {
  const { data, error } = await client
    .from("payment_methods")
    .select("id, name, kind, requires_reference, sort_order, is_active")
    .eq("organization_id", organizationId);
  if (error !== null) throw error;
  return paymentMethodRowsSchema.parse(data).map((row) => ({
    id: row.id,
    name: row.name,
    kind: row.kind,
    requiresReference: row.requires_reference,
    sortOrder: row.sort_order,
    isActive: row.is_active,
  }));
}
