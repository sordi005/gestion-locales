import "server-only";

import { notFound } from "next/navigation";

import { createClient } from "@/shared/db/server";

import { errorLogFields } from "./domain/errors";
import { organizationIdSchema } from "./domain/schemas";
import {
  toMemberView,
  type LocationView,
  type MemberRow,
  type MemberView,
  type OrganizationDetail,
  type OrganizationListItem,
  type OrganizationSummary,
} from "./domain/views";

// Lecturas de las pantallas del admin (design D1, D3). Siempre con la SESIÓN del
// super-admin (`createClient`): la base sigue siendo la frontera (RLS ADM); nunca el
// cliente admin ni la secret key. Columnas explícitas, nunca `*`. Si una lectura
// falla se loguea solo el tipo y el SQLSTATE y se lanza un error sin texto de
// Postgres. El `orgId` de la URL se valida con Zod: mal formado o inexistente es el
// 404 uniforme.

/** Una lectura del admin falló (la pantalla de error de la app la muestra). */
export class AdminReadError extends Error {
  constructor() {
    super("No se pudo leer la información. Probá de nuevo en un momento.");
    this.name = "AdminReadError";
  }
}

function readFailure(what: string, error: unknown): AdminReadError {
  console.error(
    `[platform-admin] la lectura de ${what} falló`,
    errorLogFields(error),
  );
  return new AdminReadError();
}

type OrganizationListRow = {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly status: string;
  readonly locations: readonly { readonly count: number }[] | null;
};

/** Todas las organizaciones con su cantidad de locales (activos o no). */
export async function listOrganizations(): Promise<
  readonly OrganizationListItem[]
> {
  const client = await createClient();
  const { data, error } = await client
    .from("organizations")
    .select("id, name, slug, status, locations(count)")
    .order("name", { ascending: true });
  if (error !== null) throw readFailure("las organizaciones", error);

  return ((data ?? []) as readonly OrganizationListRow[]).map((row) => ({
    id: row.id,
    name: row.name,
    slug: row.slug,
    status: row.status,
    locationCount: row.locations?.[0]?.count ?? 0,
  }));
}

/** Datos, locales y equipo de una organización; `notFound()` si el id no sirve o no existe. */
export async function getOrganizationDetail(
  orgId: string,
): Promise<OrganizationDetail> {
  const parsedId = organizationIdSchema.safeParse(orgId);
  if (!parsedId.success) notFound();

  const client = await createClient();
  const organizationResult = await client
    .from("organizations")
    .select("id, name, slug, status, timezone")
    .eq("id", parsedId.data)
    .maybeSingle();
  if (organizationResult.error !== null) {
    throw readFailure("la organización", organizationResult.error);
  }
  if (organizationResult.data === null) notFound();
  const organization: OrganizationSummary = organizationResult.data;

  const [locationsResult, membersResult] = await Promise.all([
    client
      .from("locations")
      .select("id, name, address, status")
      .eq("organization_id", parsedId.data)
      .order("name", { ascending: true }),
    client.rpc("admin_list_members", { p_organization_id: parsedId.data }),
  ]);
  if (locationsResult.error !== null) {
    throw readFailure("los locales", locationsResult.error);
  }
  if (membersResult.error !== null) {
    throw readFailure("el equipo", membersResult.error);
  }

  const locations: readonly LocationView[] = (locationsResult.data ?? []).map(
    (row) => ({
      id: row.id,
      name: row.name,
      address: row.address,
      status: row.status,
    }),
  );
  const members: MemberView[] = [];
  for (const row of (membersResult.data ?? []) as readonly MemberRow[]) {
    const member = toMemberView(row);
    if (member === null) {
      throw readFailure("el equipo", { code: "invalid-row" });
    }
    members.push(member);
  }

  return { organization, locations, members };
}
