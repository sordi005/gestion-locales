// El navegador dispara `beforeinstallprompt` una sola vez, al cargar la página,
// mucho antes de que alguien abra el menú (el panel "Cuenta" del celular ni
// siquiera está montado). Por eso se escucha al cargar el módulo y se guarda acá.
// Nada se persiste en el navegador.

export type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

export type InstallPromptState = {
  prompt: InstallPromptEvent | null;
  installed: boolean;
};

const INITIAL: InstallPromptState = { prompt: null, installed: false };

let state = INITIAL;
const listeners = new Set<() => void>();

function update(next: Partial<InstallPromptState>): void {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event) => {
    // Sin esto Chrome muestra su propio cartel; el aviso sale desde el botón.
    event.preventDefault();
    update({ prompt: event as InstallPromptEvent });
  });
  window.addEventListener("appinstalled", () => {
    update({ prompt: null, installed: true });
  });
}

export function subscribeInstallPrompt(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const getInstallPromptState = (): InstallPromptState => state;

/** Muestra el aviso nativo. Cada evento sirve una sola vez. */
export async function showInstallPrompt(): Promise<void> {
  const { prompt } = state;
  if (!prompt) return;
  await prompt.prompt();
  const { outcome } = await prompt.userChoice;
  update({ prompt: null, installed: outcome === "accepted" });
}
