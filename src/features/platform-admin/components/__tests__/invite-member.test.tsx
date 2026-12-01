import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { inviteMember } from "../../actions";
import type { InviteMemberState } from "../../domain/results";
import type { LocationView } from "../../domain/views";
import { InviteMember } from "../invite-member";

// Spec member-invitations (datos de la invitación, cuenta existente, link copiable) y
// platform-admin-area (Equipo): "Invitar" abre un diálogo con email, nombre, rol y
// locales (ocultos para el dueño, obligatorios para el resto); el botón dice lo que
// pasa según el modo de entrega; sin locales activos "Invitar" está deshabilitado
// con "Primero agregá un local". La acción está simulada.

vi.mock("../../actions", () => ({ inviteMember: vi.fn() }));

// Registra cada estado que `useActionState` le entrega al componente: el link no puede
// quedar ahí (vive solo en el estado local del diálogo y se borra al cerrar).
const actionStates = vi.hoisted(() => [] as unknown[]);
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useActionState: ((...args: Parameters<typeof actual.useActionState>) => {
      const result = actual.useActionState(...args);
      actionStates.push(result[0]);
      return result;
    }) as typeof actual.useActionState,
  };
});

const ORG = "11111111-1111-4111-8111-111111111111";
const CENTRO: LocationView = {
  id: "l-1",
  name: "Centro",
  address: null,
  status: "active",
};
const ESTE: LocationView = {
  id: "l-2",
  name: "Este",
  address: null,
  status: "active",
};
const VIEJO: LocationView = {
  id: "l-3",
  name: "Viejo",
  address: null,
  status: "inactive",
};
const URL_LINK =
  "https://app.example.com/auth/confirm?token_hash=tok_123&type=invite";

function renderInvite(
  overrides: {
    locations?: readonly LocationView[];
    deliveryMode?: "email" | "link" | null;
  } = {},
) {
  return render(
    <InviteMember
      organizationId={ORG}
      organizationName="Kiosco El Sol"
      locations={overrides.locations ?? [CENTRO, ESTE, VIEJO]}
      deliveryMode={
        overrides.deliveryMode === undefined ? "email" : overrides.deliveryMode
      }
    />,
  );
}

async function openDialog(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Invitar" }));
  return screen.getByRole("dialog", { name: "Invitar a una persona" });
}

async function fillBasics(
  user: ReturnType<typeof userEvent.setup>,
  email = "ana@ejemplo.com",
  fullName = "Ana Pérez",
) {
  await user.type(screen.getByLabelText("Email"), email);
  await user.type(screen.getByLabelText("Nombre y apellido"), fullName);
}

function sentData(): FormData {
  const call = vi.mocked(inviteMember).mock.calls[0];
  if (call === undefined) throw new Error("la acción no se llamó");
  return call[1];
}

beforeEach(() => {
  actionStates.length = 0;
  vi.mocked(inviteMember)
    .mockReset()
    .mockResolvedValue({
      result: { kind: "email" },
    });
});

describe("InviteMember: botón", () => {
  it.each([
    ["sin ningún local", []],
    ["con solo locales inactivos", [VIEJO]],
  ])(
    "%s: 'Invitar' deshabilitado y dice 'Primero agregá un local'",
    (_n, locations) => {
      renderInvite({ locations });

      expect(screen.getByRole("button", { name: "Invitar" })).toBeDisabled();
      expect(screen.getByText("Primero agregá un local")).toBeInTheDocument();
    },
  );

  it("con un local activo, 'Invitar' está habilitado y no muestra el aviso", () => {
    renderInvite({ locations: [CENTRO] });

    expect(screen.getByRole("button", { name: "Invitar" })).toBeEnabled();
    expect(
      screen.queryByText("Primero agregá un local"),
    ).not.toBeInTheDocument();
  });
});

describe("InviteMember: formulario", () => {
  it.each([
    ["email", "Invitar y mandar email"],
    ["link", "Invitar y generar link"],
    [null, "Invitar"],
  ] as const)("en modo %s el botón de enviar dice %j", async (mode, label) => {
    const user = userEvent.setup();
    renderInvite({ deliveryMode: mode });

    const dialog = await openDialog(user);

    expect(
      within(dialog).getByRole("button", { name: label }),
    ).toBeInTheDocument();
  });

  it("ofrece solo los locales activos y empieza como Empleado", async () => {
    const user = userEvent.setup();
    renderInvite();

    const dialog = await openDialog(user);

    expect(
      within(dialog).getByRole("combobox", { name: "Rol" }),
    ).toHaveTextContent("Empleado");
    expect(
      within(dialog).getByRole("checkbox", { name: "Centro" }),
    ).not.toBeChecked();
    expect(
      within(dialog).getByRole("checkbox", { name: "Este" }),
    ).toBeInTheDocument();
    expect(
      within(dialog).queryByRole("checkbox", { name: "Viejo" }),
    ).not.toBeInTheDocument();
  });

  it("el selector de locales se oculta para el dueño y vuelve para los otros roles", async () => {
    const user = userEvent.setup();
    renderInvite();
    const dialog = await openDialog(user);

    await user.click(within(dialog).getByRole("combobox", { name: "Rol" }));
    await user.click(await screen.findByRole("option", { name: "Dueño" }));
    expect(
      within(dialog).queryByRole("checkbox", { name: "Centro" }),
    ).not.toBeInTheDocument();
    expect(
      within(dialog).getByText(/accede a todos los locales/),
    ).toBeVisible();

    await user.click(within(dialog).getByRole("combobox", { name: "Rol" }));
    await user.click(await screen.findByRole("option", { name: "Encargado" }));
    expect(
      within(dialog).getByRole("checkbox", { name: "Centro" }),
    ).toBeInTheDocument();
  });

  it("manda email, nombre, rol y los locales tildados a la acción", async () => {
    const user = userEvent.setup();
    renderInvite();
    const dialog = await openDialog(user);
    await fillBasics(user);
    await user.click(within(dialog).getByRole("checkbox", { name: "Centro" }));
    await user.click(within(dialog).getByRole("checkbox", { name: "Este" }));
    await user.click(
      within(dialog).getByRole("button", { name: "Invitar y mandar email" }),
    );

    await waitFor(() => expect(inviteMember).toHaveBeenCalledTimes(1));
    const data = sentData();
    expect(data.get("organizationId")).toBe(ORG);
    expect(data.get("email")).toBe("ana@ejemplo.com");
    expect(data.get("fullName")).toBe("Ana Pérez");
    expect(data.get("role")).toBe("employee");
    expect(data.getAll("locationIds")).toEqual(["l-1", "l-2"]);
  });

  it("un dueño se manda sin locales aunque antes se hubieran tildado", async () => {
    const user = userEvent.setup();
    renderInvite();
    const dialog = await openDialog(user);
    await fillBasics(user);
    await user.click(within(dialog).getByRole("checkbox", { name: "Centro" }));
    await user.click(within(dialog).getByRole("combobox", { name: "Rol" }));
    await user.click(await screen.findByRole("option", { name: "Dueño" }));
    await user.click(
      within(dialog).getByRole("button", { name: "Invitar y mandar email" }),
    );

    await waitFor(() => expect(inviteMember).toHaveBeenCalledTimes(1));
    expect(sentData().get("role")).toBe("owner");
    expect(sentData().getAll("locationIds")).toEqual([]);
  });

  it.each([
    ["email", "Escribí un email válido.", "Email"],
    ["fullName", "Escribí el nombre de la persona.", "Nombre y apellido"],
  ])(
    "el error de %s sale junto al campo y conserva lo escrito",
    async (field, message, label) => {
      vi.mocked(inviteMember).mockResolvedValue({
        fieldErrors: { [field]: message },
      });
      const user = userEvent.setup();
      renderInvite();
      const dialog = await openDialog(user);
      await fillBasics(user, "ana@", "Ana Pérez");
      await user.click(
        within(dialog).getByRole("checkbox", { name: "Centro" }),
      );
      await user.click(
        within(dialog).getByRole("button", { name: "Invitar y mandar email" }),
      );

      const input = within(dialog).getByLabelText(label);
      await waitFor(() =>
        expect(input).toHaveAttribute("aria-invalid", "true"),
      );
      expect(input).toHaveAccessibleDescription(message);
      expect(within(dialog).getByLabelText("Email")).toHaveValue("ana@");
      expect(within(dialog).getByLabelText("Nombre y apellido")).toHaveValue(
        "Ana Pérez",
      );
      expect(
        within(dialog).getByRole("checkbox", { name: "Centro" }),
      ).toBeChecked();
    },
  );

  it("'Elegí al menos un local' sale junto a los locales", async () => {
    vi.mocked(inviteMember).mockResolvedValue({
      fieldErrors: { locationIds: "Elegí al menos un local." },
    });
    const user = userEvent.setup();
    renderInvite();
    const dialog = await openDialog(user);
    await fillBasics(user);
    await user.click(
      within(dialog).getByRole("button", { name: "Invitar y mandar email" }),
    );

    expect(
      await within(dialog).findByText("Elegí al menos un local."),
    ).toBeInTheDocument();
  });

  it("'ya es parte del comercio' (error general) se ve en el diálogo y no lo cierra", async () => {
    vi.mocked(inviteMember).mockResolvedValue({
      message: "Esa persona ya es parte de este comercio.",
    });
    const user = userEvent.setup();
    renderInvite();
    const dialog = await openDialog(user);
    await fillBasics(user);
    await user.click(within(dialog).getByRole("checkbox", { name: "Centro" }));
    await user.click(
      within(dialog).getByRole("button", { name: "Invitar y mandar email" }),
    );

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "Esa persona ya es parte de este comercio.",
    );
    expect(dialog).toBeInTheDocument();
  });

  it("mientras envía el botón queda deshabilitado con Spinner", async () => {
    vi.mocked(inviteMember).mockReturnValue(new Promise(() => {}));
    const user = userEvent.setup();
    renderInvite();
    const dialog = await openDialog(user);
    await fillBasics(user);
    await user.click(within(dialog).getByRole("checkbox", { name: "Centro" }));
    await user.click(
      within(dialog).getByRole("button", { name: "Invitar y mandar email" }),
    );

    const sending = await within(dialog).findByRole("button", {
      name: /Invitando/,
    });
    expect(sending).toBeDisabled();
  });
});

describe("InviteMember: resultado", () => {
  async function submitOk(
    user: ReturnType<typeof userEvent.setup>,
    label = "Invitar y mandar email",
  ) {
    const dialog = await openDialog(user);
    await fillBasics(user);
    await user.click(within(dialog).getByRole("checkbox", { name: "Centro" }));
    await user.click(within(dialog).getByRole("button", { name: label }));
  }

  it("por email: cierra el diálogo y avisa a qué dirección salió", async () => {
    const user = userEvent.setup();
    renderInvite();

    await submitOk(user);

    expect(
      await screen.findByText("Le mandamos la invitación a ana@ejemplo.com."),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
  });

  it("persona con cuenta: avisa que ya tenía cuenta y entra con su contraseña", async () => {
    vi.mocked(inviteMember).mockResolvedValue({
      result: { kind: "added-existing" },
    });
    const user = userEvent.setup();
    renderInvite();

    await submitOk(user);

    expect(
      await screen.findByText(
        "Ya tenía cuenta: ahora también es parte de Kiosco El Sol. Entra con su contraseña de siempre.",
      ),
    ).toBeInTheDocument();
  });

  it("por link: abre el diálogo con el link y la advertencia con el nombre, y al cerrar no queda", async () => {
    vi.mocked(inviteMember).mockResolvedValue({
      result: { kind: "link", url: URL_LINK },
    });
    const user = userEvent.setup();
    renderInvite({ deliveryMode: "link" });

    await submitOk(user, "Invitar y generar link");

    const linkDialog = await screen.findByRole("dialog", {
      name: "Link de invitación",
    });
    expect(within(linkDialog).getByLabelText("Link para copiar")).toHaveValue(
      URL_LINK,
    );
    expect(linkDialog).toHaveTextContent(
      "mandáselo solo a Ana Pérez. Vence en 1 hora.",
    );
    expect(linkDialog).not.toHaveTextContent("El link anterior ya no sirve.");

    await user.click(within(linkDialog).getByRole("button", { name: "Listo" }));

    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(screen.queryByDisplayValue(URL_LINK)).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("token_hash");
  });

  it("por link: el link no queda en el estado del formulario ni en el DOM al cerrar", async () => {
    vi.mocked(inviteMember).mockResolvedValue({
      result: { kind: "link", url: URL_LINK },
    });
    const user = userEvent.setup();
    const { container } = renderInvite({ deliveryMode: "link" });

    await submitOk(user, "Invitar y generar link");
    const linkDialog = await screen.findByRole("dialog", {
      name: "Link de invitación",
    });
    // Deja que `useActionState` aplique la respuesta de la acción antes de mirar.
    await act(async () => {
      await new Promise<void>((resolve) => queueMicrotask(resolve));
    });
    await user.click(within(linkDialog).getByRole("button", { name: "Listo" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );

    expect(JSON.stringify(actionStates)).not.toContain("tok_123");
    expect(JSON.stringify(actionStates)).not.toContain("token_hash");
    expect(container.innerHTML).not.toContain("tok_123");
    expect(document.body.innerHTML).not.toContain("tok_123");
  });

  it("si la auditoría no quedó, el aviso sale junto al resultado y sin bloquear", async () => {
    vi.mocked(inviteMember).mockResolvedValue({
      result: {
        kind: "email",
        warning:
          "La invitación salió pero no quedó registrada en la auditoría.",
      },
    } satisfies InviteMemberState);
    const user = userEvent.setup();
    renderInvite();

    await submitOk(user);

    expect(
      await screen.findByText("Le mandamos la invitación a ana@ejemplo.com."),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "La invitación salió pero no quedó registrada en la auditoría.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("después de invitar, el formulario vuelve a abrirse vacío", async () => {
    const user = userEvent.setup();
    renderInvite();
    await submitOk(user);
    await screen.findByText("Le mandamos la invitación a ana@ejemplo.com.");

    const dialog = await openDialog(user);

    expect(within(dialog).getByLabelText("Email")).toHaveValue("");
    expect(within(dialog).getByLabelText("Nombre y apellido")).toHaveValue("");
    expect(
      within(dialog).getByRole("checkbox", { name: "Centro" }),
    ).not.toBeChecked();
  });
});
