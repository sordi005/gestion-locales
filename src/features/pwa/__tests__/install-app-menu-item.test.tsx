import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Spec pwa-install "Ayuda para instalar" y app-shell "Instalar la app". El aviso
// nativo se guarda a nivel de módulo, así que cada test carga el módulo de nuevo.

const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) Version/17.5 Safari/604.1";

async function setup(userAgent?: string) {
  vi.resetModules();
  if (userAgent) {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(userAgent);
  }
  const { InstallAppMenuItem } =
    await import("../components/install-app-menu-item");
  const user = userEvent.setup();
  render(<InstallAppMenuItem />);
  return { user };
}

function offerPrompt(outcome: "accepted" | "dismissed" = "accepted") {
  const event = Object.assign(
    new Event("beforeinstallprompt", { cancelable: true }),
    {
      prompt: vi.fn(async () => {}),
      userChoice: Promise.resolve({ outcome }),
    },
  );
  act(() => {
    window.dispatchEvent(event);
  });
  return event;
}

const entry = () => screen.queryByRole("button", { name: "Instalar la app" });

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("InstallAppMenuItem", () => {
  it("abre el diálogo con el nombre del producto", async () => {
    const { user } = await setup();

    await user.click(entry()!);

    expect(
      screen.getByRole("dialog", { name: "Instalar Vendí" }),
    ).toHaveTextContent("menú del navegador");
  });

  it("en iPhone explica los dos pasos, sin botón Instalar", async () => {
    const { user } = await setup(IPHONE);

    await user.click(entry()!);

    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("Compartir");
    expect(dialog).toHaveTextContent("Agregar a inicio");
    expect(screen.queryByRole("button", { name: "Instalar" })).toBeNull();
  });

  it("con el aviso del navegador, Instalar lo dispara y la entrada desaparece", async () => {
    const { user } = await setup();
    const event = offerPrompt();
    expect(event.defaultPrevented).toBe(true);

    await user.click(entry()!);
    await user.click(screen.getByRole("button", { name: "Instalar" }));

    expect(event.prompt).toHaveBeenCalledTimes(1);
    expect(entry()).toBeNull();
    expect(localStorage).toHaveLength(0);
  });

  it("si la persona dice que no, queda la ayuda manual", async () => {
    const { user } = await setup();
    offerPrompt("dismissed");

    await user.click(entry()!);
    await user.click(screen.getByRole("button", { name: "Instalar" }));

    expect(screen.getByRole("dialog")).toHaveTextContent("menú del navegador");
    expect(screen.queryByRole("button", { name: "Instalar" })).toBeNull();
  });

  it("cuando el navegador avisa que se instaló, la entrada desaparece", async () => {
    await setup();

    act(() => {
      window.dispatchEvent(new Event("appinstalled"));
    });

    expect(entry()).toBeNull();
  });

  it("instalada, no aparece", async () => {
    vi.spyOn(window, "matchMedia").mockReturnValue({
      matches: true,
    } as MediaQueryList);

    await setup();

    expect(entry()).toBeNull();
  });

  it("Escape cierra el diálogo y devuelve el foco a la entrada", async () => {
    const { user } = await setup();

    await user.click(entry()!);
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(entry()).toHaveFocus();
  });
});
