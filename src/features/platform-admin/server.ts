// Entrada de servidor de la feature platform-admin (RSC): las lecturas de las
// pantallas del admin, siempre con la sesión del super-admin, y el modo de entrega
// de invitaciones del entorno. Las acciones están en `./actions`; la entrada pura
// (rutas y tipos) es `./index`.
export { readDeliveryMode } from "./delivery-mode";
export {
  AdminReadError,
  getOrganizationDetail,
  listOrganizations,
} from "./queries";
