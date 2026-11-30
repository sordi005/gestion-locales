import Link from "next/link";

import { ORGANIZATIONS_PATH } from "@/features/platform-admin";
import { OrganizationForm } from "@/features/platform-admin/components";
import { requirePlatformAdmin } from "@/features/tenancy/server";

/**
 * Alta de una organización (C-07): solo el super-admin; la guarda va primero y por
 * su cuenta. El formulario crea la organización con la sesión del admin y lleva a
 * su detalle.
 */
export default async function NewOrganizationPage() {
  await requirePlatformAdmin();

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-6 p-4 md:p-6">
      <div className="flex flex-col gap-2">
        <Link
          href={ORGANIZATIONS_PATH}
          className="inline-flex min-h-11 items-center text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
        >
          Volver a organizaciones
        </Link>
        <h1 className="text-xl font-semibold">Nueva organización</h1>
      </div>
      <OrganizationForm />
    </div>
  );
}
