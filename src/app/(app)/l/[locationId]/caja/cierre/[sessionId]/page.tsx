import Link from "next/link";
import { notFound } from "next/navigation";

import { LogoutButton } from "@/features/auth/components";
import { cashOpenHref } from "@/features/cash";
import { CloseSummary } from "@/features/cash/components";
import { getCashCloseSummary } from "@/features/cash/server";
import { requireLocationContext } from "@/features/tenancy/server";
import { Button } from "@/shared/ui/button";

/**
 * El resumen de una caja cerrada (C-23). Abierta, ajena, inexistente o sin permiso dan el
 * mismo 404.
 */
export default async function CashSummaryPage({
  params,
}: PageProps<"/l/[locationId]/caja/cierre/[sessionId]">) {
  const { locationId, sessionId } = await params;
  const context = await requireLocationContext(locationId);
  const summary = await getCashCloseSummary(context, sessionId);
  if (summary === null) notFound();

  return (
    <CloseSummary
      summary={summary}
      locationName={context.location.name}
      actions={
        <>
          <Button asChild variant="outline" className="h-11">
            <Link href={cashOpenHref(locationId)}>Ir a la caja</Link>
          </Button>
          <div className="flex flex-col [&>button]:h-11">
            <LogoutButton />
          </div>
        </>
      }
    />
  );
}
