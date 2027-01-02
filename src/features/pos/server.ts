import "server-only";

// Entrada del lado servidor de la feature `pos`.

import { readOpenCashSession, readTimeZone } from "@/features/cash/server";
import { checkoutMethods } from "@/features/payments";
import type { LocationContext } from "@/features/tenancy";
import { createClient } from "@/shared/db/server";

import { readPaymentMethods } from "./queries";
import type { SaleAvailability } from "./sale-screen/sale-entry";

/**
 * Si se puede vender en el local (C-19, D1): sin permiso de escritura ni se lee la
 * caja. Una lectura que falla lanza: nunca se confunde con "no hay caja abierta",
 * y nunca se cobra sin medios (C-20, D3). De la caja cruza el `id`, sin montos.
 */
export async function getSaleAvailability({
  organization,
  location,
}: LocationContext): Promise<SaleAvailability> {
  if (!organization.writable) return { status: "suspended" };
  const client = await createClient();
  const [session, timeZone, methods] = await Promise.all([
    readOpenCashSession(client, {
      organizationId: organization.id,
      locationId: location.id,
    }),
    readTimeZone(client, location.id),
    readPaymentMethods(client, organization.id),
  ]);
  return session === null
    ? { status: "no_cash" }
    : {
        status: "open",
        cashSessionId: session.id,
        cashOpenedAt: session.openedAt,
        timeZone,
        methods: checkoutMethods(methods),
      };
}
