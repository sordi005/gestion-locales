import { redirect } from "next/navigation";

import { ADMIN_ORGANIZATIONS_PATH } from "@/features/platform-admin";
import { requirePlatformAdmin } from "@/features/tenancy/server";

/**
 * `/admin` no muestra nada propio: lleva al listado de organizaciones. Llama a la
 * guarda por su cuenta y primero (quien no es super-admin recibe el 404 uniforme).
 */
export default async function AdminHome() {
  await requirePlatformAdmin();
  redirect(ADMIN_ORGANIZATIONS_PATH);
}
