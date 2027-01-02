/**
 * Carga la página de nuevo. Es lo único que corta una Server Action colgada: Next las
 * manda de a una y `router.refresh()` también espera su turno (C-20, D6).
 */
export function reloadPage(): void {
  window.location.reload();
}
