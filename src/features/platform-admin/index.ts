// Entrada pública y PURA de la feature `platform-admin` (C-07): rutas del área del
// super-admin, ítems del menú y tipos de resultado. Sin I/O (sin Next, React ni
// Supabase), así la pueden importar páginas y componentes. Las acciones viven en
// `./actions` y los componentes en `./components`.

export {
  ADMIN_NAV_ITEMS,
  ADMIN_ORGANIZATIONS_PATH,
  ADMIN_PATH,
  ADMIN_PRODUCTS_PATH,
  activeAdminNavItem,
} from "./domain/admin-nav";
export type { AdminNavItem } from "./domain/admin-nav";
export { ORGANIZATIONS_PATH, organizationDetailPath } from "./domain/paths";
export type {
  AdminError,
  AdminResult,
  CreateLocationState,
  CreateOrganizationState,
  FieldErrors,
  FormState,
  InviteMemberState,
  InviteOutcome,
  ResendOutcome,
} from "./domain/results";
