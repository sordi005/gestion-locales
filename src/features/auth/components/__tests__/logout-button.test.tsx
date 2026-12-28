import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { logout } from "../../actions";
import { collectLogoutWarnings, runLogoutCleanups } from "../../logout-cleanup";
import { LogoutButton } from "../logout-button";

// Spec auth-session "Cerrar sesión en el dispositivo actual con limpieza local":
// primero la limpieza de datos locales y después la Server Action.

vi.mock("../../actions", () => ({ logout: vi.fn() }));
vi.mock("../../logout-cleanup", () => ({
  collectLogoutWarnings: vi.fn(),
  runLogoutCleanups: vi.fn(),
}));

/** Promesa que se resuelve desde afuera, para controlar cuándo termina cada paso. */
function deferred() {
  let resolve: () => void = () => {};
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

beforeEach(() => {
  vi.mocked(logout).mockReset();
  vi.mocked(runLogoutCleanups).mockReset();
  vi.mocked(collectLogoutWarnings).mockReset().mockResolvedValue([]);
});

describe("LogoutButton", () => {
  it("muestra el botón Cerrar sesión", () => {
    render(<LogoutButton />);

    expect(screen.getByRole("button", { name: "Cerrar sesión" })).toBeEnabled();
  });

  it("corre la limpieza local y recién cuando termina llama a la acción de cerrar sesión", async () => {
    const calls: string[] = [];
    const cleanup = deferred();
    vi.mocked(runLogoutCleanups).mockImplementation(async () => {
      calls.push("limpieza: empieza");
      await cleanup.promise;
      calls.push("limpieza: termina");
    });
    vi.mocked(logout).mockImplementation(async () => {
      calls.push("logout");
      return undefined as never;
    });
    render(<LogoutButton />);

    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Cerrar sesión" }));

    await waitFor(() => expect(calls).toEqual(["limpieza: empieza"]));
    expect(logout).not.toHaveBeenCalled();

    cleanup.resolve();

    await waitFor(() => expect(logout).toHaveBeenCalledTimes(1));
    expect(calls).toEqual(["limpieza: empieza", "limpieza: termina", "logout"]);
    expect(runLogoutCleanups).toHaveBeenCalledExactlyOnceWith("logout");
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("deshabilita el botón mientras cierra la sesión, para no enviarlo dos veces", async () => {
    const cleanup = deferred();
    vi.mocked(runLogoutCleanups).mockReturnValue(cleanup.promise);
    vi.mocked(logout).mockResolvedValue(undefined as never);
    render(<LogoutButton />);

    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Cerrar sesión" }));

    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Cerrar sesión" }),
      ).toBeDisabled(),
    );
    cleanup.resolve();
    await waitFor(() => expect(logout).toHaveBeenCalledTimes(1));
  });
});

describe("LogoutButton: hay algo que se pierde", () => {
  const WARNING = "Hay una venta sin cobrar en este dispositivo.";

  async function clickLogout() {
    vi.mocked(collectLogoutWarnings).mockResolvedValue([WARNING]);
    render(<LogoutButton />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Cerrar sesión" }));
    const dialog = await screen.findByRole("alertdialog");
    return { user, dialog };
  }

  it("muestra el aviso antes de limpiar nada, con el foco en 'Volver'", async () => {
    const { dialog } = await clickLogout();

    expect(dialog).toHaveTextContent(WARNING);
    await waitFor(() =>
      expect(
        within(dialog).getByRole("button", { name: "Volver" }),
      ).toHaveFocus(),
    );
    expect(runLogoutCleanups).not.toHaveBeenCalled();
    expect(logout).not.toHaveBeenCalled();
  });

  it.each([
    ["con el botón", "{Enter}"],
    ["con Esc", "{Escape}"],
  ])("volver atrás %s no limpia ni cierra la sesión", async (_name, key) => {
    const { user, dialog } = await clickLogout();
    await waitFor(() =>
      expect(
        within(dialog).getByRole("button", { name: "Volver" }),
      ).toHaveFocus(),
    );

    await user.keyboard(key);

    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );
    expect(runLogoutCleanups).not.toHaveBeenCalled();
    expect(logout).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Cerrar sesión" })).toBeEnabled();
  });

  it("al confirmar limpia y cierra la sesión, una sola vez aunque se toque dos", async () => {
    const cleanup = deferred();
    vi.mocked(runLogoutCleanups).mockReturnValue(cleanup.promise);
    vi.mocked(logout).mockResolvedValue(undefined as never);
    const { user, dialog } = await clickLogout();
    const confirm = within(dialog).getByRole("button", {
      name: "Cerrar sesión",
    });

    await user.click(confirm);
    await waitFor(() => expect(confirm).toBeDisabled());
    await user.click(confirm);
    cleanup.resolve();

    await waitFor(() => expect(logout).toHaveBeenCalledTimes(1));
    expect(runLogoutCleanups).toHaveBeenCalledExactlyOnceWith("logout");
  });
});
