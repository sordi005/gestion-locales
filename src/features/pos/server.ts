import "server-only";

// Entrada del lado servidor de la feature `pos`.

import { readOpenCashSession, readTimeZone } from "@/features/cash/server";
import type { LocationContext } from "@/features/tenancy";
import { createClient } from "@/shared/db/server";

import type { SaleAvailability } from "./sale-screen/sale-entry";

/**
 * Si se puede vender en el local (C-19, D1): sin permiso de escritura ni se lee la
 * caja. Una lectura que falla lanza: nunca se confunde con "no hay caja abierta".
 */
export async function getSaleAvailability({
  organization,
  location,
}: LocationContext): Promise<SaleAvailability> {
  if (!organization.writable) return { status: "suspended" };
  const client = await createClient();
  const [session, timeZone] = await Promise.all([
    readOpenCashSession(client, {
      organizationId: organization.id,
      locationId: location.id,
    }),
    readTimeZone(client, location.id),
  ]);
  return session === null
    ? { status: "no_cash" }
    : { status: "open", cashOpenedAt: session.openedAt, timeZone };
}
