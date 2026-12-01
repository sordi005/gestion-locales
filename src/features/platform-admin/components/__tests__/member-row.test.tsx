import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  disableMembership,
  reactivateMembership,
  resendInvitation,
} from "../../actions";
import {
  MEMBERSHIP_ALREADY_ACTIVE_MESSAGE,
  MEMBERSHIP_ALREADY_DISABLED_MESSAGE,
  resendDecisionMessage,
} from "../../domain/errors";
import type { LocationView, MemberView } from "../../domain/views";
import { MemberRow } from "../member-row";

// Spec platform-admin-area "Equipo de la organización" y member-invitations
// ("Deshabilitar", "Reactivar", "Reenviar una invitación pendiente"): las acciones de
// cada fila dependen de su estado; "Deshabilitar" y "Reactivar" piden confirmación con
// un AlertDialog; "Reenviar invitación" no, pero muestra un Spinner y no se puede
// disparar dos veces. Las acciones están simuladas.

vi.mock("../../actions", () => ({
  disableMembership: vi.fn(),
  reactivateMembership: vi.fn(),
  resendInvitation: vi.fn(),
}));

const ORG = "11111111-1111-4111-8111-111111111111";
const MEMBERSHIP = "44444444-4444-4444-8444-444444444444";
const URL_LINK =
  "https://app.example.com/auth/confirm?token_hash=tok_123&type=invite";

const LOCATIONS: readonly LocationView[] = [
  { id: "l-1", name: "Centro", address: null, status: "active" },
  { id: "l-2", name: "Este", address: null, status: "active" },
];

const MEMBER: MemberView = {
  membershipId: MEMBERSHIP,
  userId: "u-1",
  fullName: "Ana Pérez",
  email: "ana@ejemplo.com",
  role: "employee",
  status: "active",
  locationIds: ["l-1", "l-2"],
  invitationPending: true,
};

function renderRow(member: Partial<MemberView> = {}) {
  render(
    <ul>
      <MemberRow
        member={{ ...MEMBER, ...member }}
        organizationId={ORG}
        organizationName="Kiosco El Sol"
        locations={LOCATIONS}
      />
    </ul>,
  );
  return screen.getByRole("listitem");
}

beforeEach(() => {
  vi.mocked(disableMembership)
    .mockReset()
    .mockResolvedValue({ ok: true, value: { membershipId: MEMBERSHIP } });
  vi.mocked(reactivateMembership)
    .mockReset()
    .mockResolvedValue({ ok: true, value: { membershipId: MEMBERSHIP } });
  vi.mocked(resendInvitation)
    .mockReset()
    .mockResolvedValue({
      ok: true,
      value: {
        kind: "email",
        email: "ana@ejemplo.com",
        notice: "El link anterior ya no sirve.",
      },
    });
});

describe("MemberRow: datos", () => {
  it("muestra nombre, email, rol, locales y estado", () => {
    const row = renderRow({ invitationPending: false });

    expect(row).toHaveTextContent("Ana Pérez");
    expect(row).toHaveTextContent("ana@ejemplo.com");
    expect(row).toHaveTextContent("Empleado");
    expect(row).toHaveTextContent("Centro, Este");
    expect(row).toHaveTextContent("Activa");
    expect(row).not.toHaveTextContent("Invitación pendiente");
  });

  it("la insignia 'Invitación pendiente' aparece si la cuenta nunca confirmó", () => {
    const row = renderRow({ invitationPending: true });

    expect(within(row).getByText("Invitación pendiente")).toBeInTheDocument();
  });

  it("el dueño ve 'Todos los locales' y sin nombre se muestra el email", () => {
    const row = renderRow({ role: "owner", locationIds: [], fullName: "" });

    expect(row).toHaveTextContent("Dueño");
    expect(row).toHaveTextContent("Todos los locales");
    expect(within(row).getAllByText("ana@ejemplo.com").length).toBeGreaterThan(
      0,
    );
  });
});

describe("MemberRow: acciones según el estado", () => {
  it.each([
    [
      "activa + pendiente",
      { status: "active", invitationPending: true },
      ["Reenviar invitación", "Deshabilitar"],
      ["Reactivar"],
    ],
    [
      "activa + aceptada",
      { status: "active", invitationPending: false },
      ["Deshabilitar"],
      ["Reenviar invitación", "Reactivar"],
    ],
    [
      "deshabilitada + pendiente",
      { status: "disabled", invitationPending: true },
      ["Reactivar"],
      ["Reenviar invitación", "Deshabilitar"],
    ],
    [
      "deshabilitada + aceptada",
      { status: "disabled", invitationPending: false },
      ["Reactivar"],
      ["Reenviar invitación", "Deshabilitar"],
    ],
  ] as const)("%s", (_name, member, present, absent) => {
    const row = renderRow(member);

    for (const label of present) {
      expect(
        within(row).getByRole("button", { name: new RegExp(`^${label}`) }),
      ).toBeInTheDocument();
    }
    for (const label of absent) {
      expect(
        within(row).queryByRole("button", { name: new RegExp(`^${label}`) }),
      ).not.toBeInTheDocument();
    }
  });

  it("una fila deshabilitada dice 'Deshabilitada'", () => {
    const row = renderRow({ status: "disabled" });

    expect(row).toHaveTextContent("Deshabilitada");
    expect(row).not.toHaveTextContent("Activa");
  });
});

describe("MemberRow: Deshabilitar", () => {
  it("pide confirmación con el texto del spec", async () => {
    const user = userEvent.setup();
    const row = renderRow();

    await user.click(
      within(row).getByRole("button", { name: /^Deshabilitar/ }),
    );

    const dialog = screen.getByRole("alertdialog", {
      name: "¿Deshabilitar a Ana Pérez?",
    });
    expect(dialog).toHaveAccessibleDescription(
      "Deja de poder entrar a Kiosco El Sol en su próximo toque.",
    );
    expect(disableMembership).not.toHaveBeenCalled();
  });

  it("'Cancelar' no llama a la acción y la fila sigue activa", async () => {
    const user = userEvent.setup();
    const row = renderRow();
    await user.click(
      within(row).getByRole("button", { name: /^Deshabilitar/ }),
    );

    await user.click(screen.getByRole("button", { name: "Cancelar" }));

    expect(disableMembership).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );
    expect(row).toHaveTextContent("Activa");
  });

  it("al confirmar llama a la acción con la membresía y la fila pasa a 'Deshabilitada'", async () => {
    const user = userEvent.setup();
    const row = renderRow();
    await user.click(
      within(row).getByRole("button", { name: /^Deshabilitar/ }),
    );

    await user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Deshabilitar",
      }),
    );

    await waitFor(() => expect(row).toHaveTextContent("Deshabilitada"));
    expect(disableMembership).toHaveBeenCalledTimes(1);
    expect(disableMembership).toHaveBeenCalledWith({
      membershipId: MEMBERSHIP,
    });
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(
      within(row).getByRole("button", { name: /^Reactivar/ }),
    ).toBeInTheDocument();
    expect(
      within(row).queryByRole("button", { name: /^Deshabilitar/ }),
    ).not.toBeInTheDocument();
  });

  it("si la acción falla, el error se ve junto a la fila y el estado no cambia", async () => {
    vi.mocked(disableMembership).mockResolvedValue({
      ok: false,
      error: { message: MEMBERSHIP_ALREADY_DISABLED_MESSAGE },
    });
    const user = userEvent.setup();
    const row = renderRow();
    await user.click(
      within(row).getByRole("button", { name: /^Deshabilitar/ }),
    );

    await user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Deshabilitar",
      }),
    );

    expect(await within(row).findByRole("alert")).toHaveTextContent(
      MEMBERSHIP_ALREADY_DISABLED_MESSAGE,
    );
    expect(row).toHaveTextContent("Activa");
  });

  it("mientras corre, la confirmación queda deshabilitada y un segundo toque no vuelve a llamar", async () => {
    vi.mocked(disableMembership).mockReturnValue(new Promise(() => {}));
    const user = userEvent.setup();
    const row = renderRow();
    await user.click(
      within(row).getByRole("button", { name: /^Deshabilitar/ }),
    );
    const dialog = screen.getByRole("alertdialog");

    await user.click(
      within(dialog).getByRole("button", { name: "Deshabilitar" }),
    );

    const working = await within(dialog).findByRole("button", {
      name: /Deshabilitando/,
    });
    expect(working).toBeDisabled();
    await user.click(working);
    expect(disableMembership).toHaveBeenCalledTimes(1);
  });
});

describe("MemberRow: Reactivar", () => {
  const DISABLED = { status: "disabled", invitationPending: false } as const;

  it("pide confirmación con el texto del spec", async () => {
    const user = userEvent.setup();
    const row = renderRow(DISABLED);

    await user.click(within(row).getByRole("button", { name: /^Reactivar/ }));

    const dialog = screen.getByRole("alertdialog", {
      name: "¿Reactivar a Ana Pérez?",
    });
    expect(dialog).toHaveAccessibleDescription(
      "Vuelve a poder entrar a Kiosco El Sol con su rol y sus locales de antes.",
    );
    expect(reactivateMembership).not.toHaveBeenCalled();
  });

  it("'Cancelar' no llama a la acción y la fila sigue 'Deshabilitada'", async () => {
    const user = userEvent.setup();
    const row = renderRow(DISABLED);
    await user.click(within(row).getByRole("button", { name: /^Reactivar/ }));

    await user.click(screen.getByRole("button", { name: "Cancelar" }));

    expect(reactivateMembership).not.toHaveBeenCalled();
    expect(row).toHaveTextContent("Deshabilitada");
  });

  it("al confirmar la fila pasa a 'Activa' y ofrece 'Deshabilitar'", async () => {
    const user = userEvent.setup();
    const row = renderRow(DISABLED);
    await user.click(within(row).getByRole("button", { name: /^Reactivar/ }));

    await user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Reactivar",
      }),
    );

    await waitFor(() => expect(row).toHaveTextContent("Activa"));
    expect(reactivateMembership).toHaveBeenCalledWith({
      membershipId: MEMBERSHIP,
    });
    expect(
      within(row).getByRole("button", { name: /^Deshabilitar/ }),
    ).toBeInTheDocument();
  });

  it("si la invitación seguía pendiente, al reactivar vuelve 'Reenviar invitación'", async () => {
    const user = userEvent.setup();
    const row = renderRow({ status: "disabled", invitationPending: true });
    await user.click(within(row).getByRole("button", { name: /^Reactivar/ }));

    await user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Reactivar",
      }),
    );

    expect(
      await within(row).findByRole("button", {
        name: /^Reenviar invitación/,
      }),
    ).toBeInTheDocument();
  });

  it("el error de 'ya estaba activa' se ve junto a la fila", async () => {
    vi.mocked(reactivateMembership).mockResolvedValue({
      ok: false,
      error: { message: MEMBERSHIP_ALREADY_ACTIVE_MESSAGE },
    });
    const user = userEvent.setup();
    const row = renderRow(DISABLED);
    await user.click(within(row).getByRole("button", { name: /^Reactivar/ }));

    await user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Reactivar",
      }),
    );

    expect(await within(row).findByRole("alert")).toHaveTextContent(
      MEMBERSHIP_ALREADY_ACTIVE_MESSAGE,
    );
    expect(row).toHaveTextContent("Deshabilitada");
  });

  it("si el servidor ya mandó la fila actualizada, manda el estado del servidor", async () => {
    const user = userEvent.setup();
    const element = (member: MemberView) => (
      <ul>
        <MemberRow
          member={member}
          organizationId={ORG}
          organizationName="Kiosco El Sol"
          locations={LOCATIONS}
        />
      </ul>
    );
    const { rerender } = render(
      element({ ...MEMBER, status: "disabled", invitationPending: false }),
    );
    await user.click(screen.getByRole("button", { name: /^Reactivar/ }));
    await user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Reactivar",
      }),
    );
    await screen.findByRole("button", { name: /^Deshabilitar/ });

    // Después otra persona la deshabilita: el servidor manda `disabled` otra vez.
    rerender(
      element({ ...MEMBER, status: "active", invitationPending: false }),
    );
    rerender(
      element({ ...MEMBER, status: "disabled", invitationPending: false }),
    );

    expect(screen.getAllByRole("listitem").at(-1)).toHaveTextContent(
      "Deshabilitada",
    );
  });
});

describe("MemberRow: Reenviar invitación", () => {
  it("llama a la acción con la organización y la membresía, sin pedir confirmación", async () => {
    const user = userEvent.setup();
    const row = renderRow();

    await user.click(
      within(row).getByRole("button", { name: /^Reenviar invitación/ }),
    );

    await waitFor(() => expect(resendInvitation).toHaveBeenCalledTimes(1));
    expect(resendInvitation).toHaveBeenCalledWith({
      organizationId: ORG,
      membershipId: MEMBERSHIP,
    });
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("mientras corre muestra un Spinner y queda deshabilitado: un segundo toque no vuelve a llamar", async () => {
    let finish: (value: never) => void = () => {};
    vi.mocked(resendInvitation).mockReturnValue(
      new Promise((resolve) => {
        finish = resolve as (value: never) => void;
      }),
    );
    const user = userEvent.setup();
    const row = renderRow();
    await user.click(
      within(row).getByRole("button", { name: /^Reenviar invitación/ }),
    );

    const working = await within(row).findByRole("button", {
      name: /Reenviando/,
    });
    expect(working).toBeDisabled();
    expect(
      within(row).getByRole("status", { name: "Reenviando" }),
    ).toBeInTheDocument();
    await user.click(working);
    expect(resendInvitation).toHaveBeenCalledTimes(1);

    finish({
      ok: true,
      value: { kind: "email", email: "ana@ejemplo.com", notice: "x" },
    } as never);
    await waitFor(() =>
      expect(
        within(row).getByRole("button", { name: /^Reenviar invitación/ }),
      ).toBeEnabled(),
    );
  });

  it("modo email: avisa a qué dirección salió y que el link anterior ya no sirve", async () => {
    const user = userEvent.setup();
    const row = renderRow();

    await user.click(
      within(row).getByRole("button", { name: /^Reenviar invitación/ }),
    );

    expect(
      await within(row).findByText(
        "Le reenviamos la invitación a ana@ejemplo.com. El link anterior ya no sirve.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("modo link: abre el diálogo con el link nuevo, la advertencia con el nombre y 'El link anterior ya no sirve.'", async () => {
    vi.mocked(resendInvitation).mockResolvedValue({
      ok: true,
      value: {
        kind: "link",
        url: URL_LINK,
        notice: "El link anterior ya no sirve.",
      },
    });
    const user = userEvent.setup();
    const row = renderRow();

    await user.click(
      within(row).getByRole("button", { name: /^Reenviar invitación/ }),
    );

    const dialog = await screen.findByRole("dialog", {
      name: "Link de invitación",
    });
    expect(within(dialog).getByLabelText("Link para copiar")).toHaveValue(
      URL_LINK,
    );
    expect(dialog).toHaveTextContent(
      "Este link es una llave: mandáselo solo a Ana Pérez. Vence en 1 hora.",
    );
    expect(dialog).toHaveTextContent("El link anterior ya no sirve.");

    await user.click(within(dialog).getByRole("button", { name: "Listo" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(screen.queryByDisplayValue(URL_LINK)).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("token_hash");
    expect(row).toHaveTextContent("Invitación pendiente");
  });

  it("si la auditoría no quedó, el aviso sale junto a la fila sin bloquear", async () => {
    vi.mocked(resendInvitation).mockResolvedValue({
      ok: true,
      value: {
        kind: "email",
        email: "ana@ejemplo.com",
        notice: "El link anterior ya no sirve.",
        warning:
          "La invitación salió pero no quedó registrada en la auditoría.",
      },
    });
    const user = userEvent.setup();
    const row = renderRow();

    await user.click(
      within(row).getByRole("button", { name: /^Reenviar invitación/ }),
    );

    expect(
      await within(row).findByText(
        "La invitación salió pero no quedó registrada en la auditoría.",
      ),
    ).toBeInTheDocument();
    expect(
      within(row).getByText(/Le reenviamos la invitación a ana@ejemplo.com/),
    ).toBeInTheDocument();
    expect(within(row).queryByRole("alert")).not.toBeInTheDocument();
  });

  it.each([
    ["already-accepted", resendDecisionMessage("already-accepted")],
    ["disabled", resendDecisionMessage("disabled")],
    [
      "rate_limited",
      "Se mandaron demasiados emails: probá de nuevo en un rato.",
    ],
  ])(
    "el error '%s' se ve en castellano junto a la fila",
    async (_name, message) => {
      vi.mocked(resendInvitation).mockResolvedValue({
        ok: false,
        error: { message },
      });
      const user = userEvent.setup();
      const row = renderRow();

      await user.click(
        within(row).getByRole("button", { name: /^Reenviar invitación/ }),
      );

      expect(await within(row).findByRole("alert")).toHaveTextContent(message);
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(
        within(row).getByRole("button", { name: /^Reenviar invitación/ }),
      ).toBeEnabled();
    },
  );

  it("un resultado nuevo reemplaza al aviso anterior", async () => {
    vi.mocked(resendInvitation)
      .mockResolvedValueOnce({ ok: false, error: { message: "Falló." } })
      .mockResolvedValueOnce({
        ok: true,
        value: {
          kind: "email",
          email: "ana@ejemplo.com",
          notice: "El link anterior ya no sirve.",
        },
      });
    const user = userEvent.setup();
    const row = renderRow();

    await user.click(
      within(row).getByRole("button", { name: /^Reenviar invitación/ }),
    );
    await within(row).findByText("Falló.");
    await user.click(
      within(row).getByRole("button", { name: /^Reenviar invitación/ }),
    );

    await within(row).findByText(/Le reenviamos la invitación/);
    expect(within(row).queryByText("Falló.")).not.toBeInTheDocument();
  });
});
