import Link from "next/link";

import { Badge } from "@/shared/ui/badge";

import { ORGANIZATIONS_PATH } from "../domain/paths";
import { timezoneLabel } from "../domain/timezones";
import {
  ORGANIZATION_STATUS_LABELS,
  type OrganizationDetail,
} from "../domain/views";
import { InviteMember, type DeliveryMode } from "./invite-member";
import { LocationsSection } from "./locations-section";
import { MemberRow } from "./member-row";

type OrganizationDetailViewProps = {
  readonly detail: OrganizationDetail;
  /** Cómo llega la invitación en este entorno (lo lee la página en el servidor). */
  readonly deliveryMode: DeliveryMode | null;
};

/**
 * Detalle de una organización (C-07): sus datos, sus locales con "Agregar local" y
 * su equipo con "Invitar". Es un componente de servidor: las partes que se tocan
 * (formularios, diálogos y botones de cada fila) son componentes cliente.
 */
export function OrganizationDetailView({
  detail,
  deliveryMode,
}: OrganizationDetailViewProps) {
  const { organization, locations, members } = detail;

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-8 p-4 md:p-6">
      <header className="flex flex-col gap-2">
        <Link
          href={ORGANIZATIONS_PATH}
          className="inline-flex min-h-11 items-center self-start text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
        >
          Volver a organizaciones
        </Link>
        <h1 className="text-xl font-semibold break-words">
          {organization.name}
        </h1>
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <span>{organization.slug}</span>
          <Badge variant="secondary">
            {ORGANIZATION_STATUS_LABELS[organization.status] ??
              organization.status}
          </Badge>
          <span>{timezoneLabel(organization.timezone)}</span>
        </div>
      </header>

      <LocationsSection
        organizationId={organization.id}
        locations={locations}
      />

      <section aria-labelledby="equipo-titulo" className="flex flex-col gap-4">
        <h2 id="equipo-titulo" className="text-lg font-semibold">
          Equipo
        </h2>
        <InviteMember
          organizationId={organization.id}
          organizationName={organization.name}
          locations={locations}
          deliveryMode={deliveryMode}
        />
        {members.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Todavía no hay nadie en el equipo.
          </p>
        ) : (
          <ul aria-label="Equipo" className="flex flex-col gap-3">
            {members.map((member) => (
              <MemberRow
                key={member.membershipId}
                member={member}
                organizationId={organization.id}
                organizationName={organization.name}
                locations={locations}
              />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
