import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/shared/db/types";

import type { InvitationDb } from "./run-invitation";

// Adaptador de las RPCs `admin_*` de membresías al puerto `InvitationDb`. Recibe el
// cliente con la SESIÓN DEL ADMIN (nunca el de la secret key): la base sigue siendo
// la frontera. Solo traduce nombres de parámetros (y lee, para `checkTarget`, el estado
// de la organización y de los locales); no decide nada.

export function createInvitationDb(
  client: Pick<SupabaseClient<Database>, "rpc" | "from">,
): InvitationDb {
  return {
    checkTarget: async ({ organizationId, locationIds }) => {
      const organization = await client
        .from("organizations")
        .select("status")
        .eq("id", organizationId)
        .maybeSingle();
      if (organization.error !== null) {
        return { data: null, error: organization.error };
      }
      let activeLocationIds: string[] = [];
      if (organization.data !== null && locationIds.length > 0) {
        const locations = await client
          .from("locations")
          .select("id")
          .eq("organization_id", organizationId)
          .eq("status", "active")
          .in("id", [...locationIds]);
        if (locations.error !== null) {
          return { data: null, error: locations.error };
        }
        activeLocationIds = locations.data.map((row) => row.id);
      }
      return {
        data: {
          organizationStatus: organization.data?.status ?? null,
          activeLocationIds,
        },
        error: null,
      };
    },
    findUserByEmail: (email) =>
      client.rpc("admin_find_user_by_email", { p_email: email }),
    addMembership: ({ organizationId, userId, role, locationIds }) =>
      client.rpc("admin_add_membership", {
        p_organization_id: organizationId,
        p_user_id: userId,
        p_role: role,
        p_location_ids: [...locationIds],
      }),
    listMembers: (organizationId) =>
      client.rpc("admin_list_members", { p_organization_id: organizationId }),
    recordInvitation: ({ membershipId, delivery, account, resend }) =>
      client.rpc("admin_record_invitation", {
        p_membership_id: membershipId,
        p_delivery: delivery,
        p_account: account,
        ...(resend === true ? { p_resend: true } : {}),
      }),
  };
}
