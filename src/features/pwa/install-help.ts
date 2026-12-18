export type InstallHelp = "installed" | "native" | "ios" | "manual";

type InstallContext = {
  userAgent: string;
  /** El iPad moderno se presenta como Mac: solo lo delata la pantalla táctil. */
  maxTouchPoints: number;
  isStandalone: boolean;
  /** El navegador ofreció su aviso (`beforeinstallprompt`). */
  hasNativePrompt: boolean;
};

export function decideInstallHelp({
  userAgent,
  maxTouchPoints,
  isStandalone,
  hasNativePrompt,
}: InstallContext): InstallHelp {
  if (isStandalone) return "installed";
  if (hasNativePrompt) return "native";
  const isIos =
    /iPhone|iPad|iPod/.test(userAgent) ||
    (userAgent.includes("Macintosh") && maxTouchPoints > 1);
  return isIos ? "ios" : "manual";
}
