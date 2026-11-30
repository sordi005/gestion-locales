import Link from "next/link";

import { Badge } from "@/shared/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/shared/ui/table";

import { organizationDetailPath } from "../domain/paths";
import {
  ORGANIZATION_STATUS_LABELS,
  type OrganizationListItem,
} from "../domain/views";

const LINK_CLASS =
  "font-medium underline-offset-4 hover:underline focus-visible:underline";

function statusLabel(status: string): string {
  return ORGANIZATION_STATUS_LABELS[status] ?? status;
}

function locationsText(count: number): string {
  if (count === 0) return "Sin locales";
  return count === 1 ? "1 local" : `${count} locales`;
}

/**
 * Listado de organizaciones (C-07, D9). En PC, una tabla; en celular, tarjetas.
 * Los dos dibujos están en el DOM y el CSS (`md:`) muestra uno: la lista de
 * tarjetas lleva su nombre ("Organizaciones") y la tabla es la tabla. Sin
 * estado ni efectos: es un componente de servidor.
 */
export function OrganizationsList({
  organizations,
}: {
  readonly organizations: readonly OrganizationListItem[];
}) {
  if (organizations.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Todavía no hay organizaciones. Creá la primera.
      </p>
    );
  }

  return (
    <>
      <div className="hidden md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Nombre</TableHead>
              <TableHead>Slug</TableHead>
              <TableHead>Estado</TableHead>
              <TableHead className="text-right">Locales</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {organizations.map((organization) => (
              <TableRow key={organization.id}>
                <TableCell>
                  <Link
                    href={organizationDetailPath(organization.id)}
                    className={`${LINK_CLASS} inline-flex min-h-11 items-center`}
                  >
                    {organization.name}
                  </Link>
                </TableCell>
                <TableCell className="text-muted-foreground">
                  {organization.slug}
                </TableCell>
                <TableCell>
                  <Badge variant="secondary">
                    {statusLabel(organization.status)}
                  </Badge>
                </TableCell>
                <TableCell className="text-right">
                  {organization.locationCount}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <ul aria-label="Organizaciones" className="flex flex-col gap-3 md:hidden">
        {organizations.map((organization) => (
          <li
            key={organization.id}
            className="flex flex-col gap-1 rounded-xl border bg-card p-4"
          >
            <Link
              href={organizationDetailPath(organization.id)}
              className={`${LINK_CLASS} flex min-h-11 items-center text-base`}
            >
              {organization.name}
            </Link>
            <p className="text-sm text-muted-foreground">{organization.slug}</p>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <Badge variant="secondary">
                {statusLabel(organization.status)}
              </Badge>
              <span>{locationsText(organization.locationCount)}</span>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
