import { MEMBER_ROLES, type MemberRole } from "./schemas";

// Lo que las pantallas del admin leen de la base, ya como DTOs (nunca filas) y con
// los textos que ve la persona. Módulo puro: sin I/O.

export type OrganizationListItem = {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly status: string;
  readonly locationCount: number;
};

export type OrganizationSummary = {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly status: string;
  readonly timezone: string;
};

export type LocationView = {
  readonly id: string;
  readonly name: string;
  readonly address: string | null;
  readonly status: string;
};

export type MembershipStatus = "active" | "disabled";

export type MemberView = {
  readonly membershipId: string;
  readonly userId: string;
  readonly fullName: string;
  readonly email: string;
  readonly role: MemberRole;
  readonly status: MembershipStatus;
  readonly locationIds: readonly string[];
  readonly invitationPending: boolean;
};

export type OrganizationDetail = {
  readonly organization: OrganizationSummary;
  readonly locations: readonly LocationView[];
  readonly members: readonly MemberView[];
};

/** Fila de `admin_list_members` (la forma de `src/shared/db/types.ts`). */
export type MemberRow = {
  readonly membership_id: string;
  readonly user_id: string;
  readonly full_name: string;
  readonly email: string;
  readonly role: string;
  readonly status: string;
  readonly location_ids: readonly string[];
  readonly invitation_pending: boolean;
};

function isMemberRole(value: string): value is MemberRole {
  return (MEMBER_ROLES as readonly string[]).includes(value);
}

function isMembershipStatus(value: string): value is MembershipStatus {
  return value === "active" || value === "disabled";
}

/** `null` si el rol o el estado no son los conocidos (la lectura lo trata como falla). */
export function toMemberView(row: MemberRow): MemberView | null {
  if (!isMemberRole(row.role) || !isMembershipStatus(row.status)) return null;
  return {
    membershipId: row.membership_id,
    userId: row.user_id,
    fullName: row.full_name,
    email: row.email,
    role: row.role,
    status: row.status,
    locationIds: row.location_ids,
    invitationPending: row.invitation_pending,
  };
}

export const ROLE_LABELS: Readonly<Record<MemberRole, string>> = {
  owner: "Dueño",
  manager: "Encargado",
  employee: "Empleado",
};

export const STATUS_LABELS: Readonly<Record<MembershipStatus, string>> = {
  active: "Activa",
  disabled: "Deshabilitada",
};

export const ORGANIZATION_STATUS_LABELS: Readonly<Record<string, string>> = {
  active: "Activa",
  suspended: "Suspendida",
};

export const LOCATION_STATUS_LABELS: Readonly<Record<string, string>> = {
  active: "Activo",
  inactive: "Inactivo",
};

/** El nombre a mostrar: `full_name`, o el email si no tiene (RN-AU-03). */
export function memberDisplayName(member: {
  readonly fullName: string;
  readonly email: string;
}): string {
  const name = member.fullName.trim();
  return name === "" ? member.email : name;
}

/** Los locales de la persona por nombre; el dueño accede a todos (RN-TE-03). */
export function memberLocationsLabel(
  member: Pick<MemberView, "role" | "locationIds">,
  locations: readonly Pick<LocationView, "id" | "name">[],
): string {
  if (member.role === "owner") return "Todos los locales";
  const names = member.locationIds
    .map((id) => locations.find((location) => location.id === id)?.name)
    .filter((name): name is string => name !== undefined);
  return names.length === 0 ? "Sin locales" : names.join(", ");
}

export type MemberActions = {
  readonly resend: boolean;
  readonly disable: boolean;
  readonly reactivate: boolean;
};

/**
 * Qué botones tiene cada fila del equipo (design D9): activa con invitación
 * pendiente → "Reenviar invitación" y "Deshabilitar"; activa ya aceptada → solo
 * "Deshabilitar"; deshabilitada (pendiente o no) → solo "Reactivar".
 */
export function memberActions(
  member: Pick<MemberView, "status" | "invitationPending">,
): MemberActions {
  if (member.status === "disabled") {
    return { resend: false, disable: false, reactivate: true };
  }
  return {
    resend: member.invitationPending,
    disable: true,
    reactivate: false,
  };
}

/** ¿Hay al menos un local activo? Si no, no se puede invitar (design D9). */
export function hasActiveLocation(
  locations: readonly Pick<LocationView, "status">[],
): boolean {
  return locations.some((location) => location.status === "active");
}
