import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { InviteLinkDialog, type InviteLink } from "../invite-link-dialog";

// Spec member-invitations "Link copiable que no se guarda": el link completo, un
// botón "Copiar" que lo copia y confirma "Copiado", la advertencia con el nombre de
// la persona y "Listo" para cerrar. Nada en localStorage/sessionStorage, y una vez
// cerrado el link no vuelve a verse. En un reenvío suma "El link anterior ya no
// sirve.".

const URL_LINK =
  "https://app.example.com/auth/confirm?token_hash=abcDEF_123-xyz&type=invite";

const LINK: InviteLink = { url: URL_LINK, personName: "Ana Pérez" };

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
  window.sessionStorage.clear();
});

describe("InviteLinkDialog", () => {
  it("muestra el link completo, la advertencia con el nombre y 'Listo'", () => {
    render(<InviteLinkDialog link={LINK} onClose={() => {}} />);

    const dialog = screen.getByRole("dialog", { name: "Link de invitación" });
    expect(screen.getByLabelText("Link para copiar")).toHaveValue(URL_LINK);
    expect(dialog).toHaveTextContent(
      "Este link es una llave: mandáselo solo a Ana Pérez. Vence en 1 hora.",
    );
    expect(dialog).not.toHaveTextContent("El link anterior ya no sirve.");
    expect(screen.getByRole("button", { name: "Copiar" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Listo" })).toBeEnabled();
  });

  it("en un reenvío avisa también que el link anterior ya no sirve", () => {
    render(
      <InviteLinkDialog
        link={{ ...LINK, notice: "El link anterior ya no sirve." }}
        onClose={() => {}}
      />,
    );

    expect(screen.getByRole("dialog")).toHaveTextContent(
      "El link anterior ya no sirve.",
    );
  });

  it("'Copiar' deja el link en el portapapeles y confirma 'Copiado'", async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText");
    render(<InviteLinkDialog link={LINK} onClose={() => {}} />);

    await user.click(screen.getByRole("button", { name: "Copiar" }));

    expect(writeText).toHaveBeenCalledWith(URL_LINK);
    expect(await navigator.clipboard.readText()).toBe(URL_LINK);
    expect(
      await screen.findByRole("button", { name: "Copiado" }),
    ).toBeInTheDocument();
  });

  it("si el navegador no deja copiar, lo dice y no confirma 'Copiado'", async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(
      new Error("denied"),
    );
    render(<InviteLinkDialog link={LINK} onClose={() => {}} />);

    await user.click(screen.getByRole("button", { name: "Copiar" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "No se pudo copiar: seleccioná el link y copialo a mano.",
    );
    expect(
      screen.queryByRole("button", { name: "Copiado" }),
    ).not.toBeInTheDocument();
  });

  it("no guarda el link ni en localStorage ni en sessionStorage", async () => {
    const user = userEvent.setup();
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    render(<InviteLinkDialog link={LINK} onClose={() => {}} />);

    await user.click(screen.getByRole("button", { name: "Copiar" }));
    await screen.findByRole("button", { name: "Copiado" });

    expect(setItem).not.toHaveBeenCalled();
    expect(window.localStorage).toHaveLength(0);
    expect(window.sessionStorage).toHaveLength(0);
  });

  it("'Listo' cierra y, con el link ya borrado por quien lo guardaba, no queda en pantalla", async () => {
    const user = userEvent.setup();

    function Holder() {
      const [link, setLink] = useState<InviteLink | null>(LINK);
      return <InviteLinkDialog link={link} onClose={() => setLink(null)} />;
    }
    render(<Holder />);

    await user.click(screen.getByRole("button", { name: "Listo" }));

    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(document.body).not.toHaveTextContent("token_hash");
    expect(screen.queryByDisplayValue(URL_LINK)).not.toBeInTheDocument();
  });

  it("al cerrar con Escape también avisa para que se borre el link", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<InviteLinkDialog link={LINK} onClose={onClose} />);

    await user.keyboard("{Escape}");

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("sin link no dibuja nada", () => {
    render(<InviteLinkDialog link={null} onClose={() => {}} />);

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("al abrir otro link después del primero, vuelve a decir 'Copiar' (no arrastra el 'Copiado')", async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <InviteLinkDialog link={LINK} onClose={() => {}} />,
    );
    await user.click(screen.getByRole("button", { name: "Copiar" }));
    await screen.findByRole("button", { name: "Copiado" });

    rerender(<InviteLinkDialog link={null} onClose={() => {}} />);
    rerender(
      <InviteLinkDialog
        link={{ url: `${URL_LINK}2`, personName: "Beto" }}
        onClose={() => {}}
      />,
    );

    expect(screen.getByRole("button", { name: "Copiar" })).toBeInTheDocument();
  });
});
