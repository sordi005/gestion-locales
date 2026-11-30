import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createLocation } from "../../actions";
import type { LocationView } from "../../domain/views";
import { LocationsSection } from "../locations-section";

// Spec platform-admin-area "Detalle de la organización con sus locales": la lista
// de locales (nombre, dirección, estado) y el formulario "Agregar local" (nombre
// obligatorio, dirección opcional) con los errores en castellano junto al campo.
// La acción está simulada; la lista viene del servidor (revalidatePath la refresca).

vi.mock("../../actions", () => ({ createLocation: vi.fn() }));

const ORG = "11111111-1111-4111-8111-111111111111";

const CENTRO: LocationView = {
  id: "l-1",
  name: "Centro",
  address: "San Martín 100",
  status: "active",
};
const ESTE: LocationView = {
  id: "l-2",
  name: "Este",
  address: null,
  status: "inactive",
};

beforeEach(() => {
  vi.mocked(createLocation)
    .mockReset()
    .mockResolvedValue({
      result: { locationId: "l-9" },
    });
});

function renderSection(locations: readonly LocationView[] = [CENTRO, ESTE]) {
  return render(
    <LocationsSection organizationId={ORG} locations={locations} />,
  );
}

describe("LocationsSection", () => {
  it("lista cada local con su dirección y su estado", () => {
    renderSection();

    const list = screen.getByRole("list", { name: "Locales" });
    const [centro, este] = within(list).getAllByRole("listitem");
    expect(centro).toHaveTextContent("Centro");
    expect(centro).toHaveTextContent("San Martín 100");
    expect(centro).toHaveTextContent("Activo");
    expect(este).toHaveTextContent("Este");
    expect(este).toHaveTextContent("Sin dirección");
    expect(este).toHaveTextContent("Inactivo");
  });

  it("sin locales lo avisa y no dibuja la lista", () => {
    renderSection([]);

    expect(
      screen.getByText("Esta organización todavía no tiene locales."),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("list", { name: "Locales" }),
    ).not.toBeInTheDocument();
  });

  it("manda la organización, el nombre y la dirección a la acción", async () => {
    const user = userEvent.setup();
    renderSection();

    await user.type(screen.getByLabelText("Nombre del local"), "Norte");
    await user.type(
      screen.getByLabelText("Dirección (opcional)"),
      "Belgrano 5",
    );
    await user.click(screen.getByRole("button", { name: "Agregar local" }));

    await waitFor(() => expect(createLocation).toHaveBeenCalledTimes(1));
    const data = vi.mocked(createLocation).mock.calls[0]![1];
    expect(data.get("organizationId")).toBe(ORG);
    expect(data.get("name")).toBe("Norte");
    expect(data.get("address")).toBe("Belgrano 5");
  });

  it("al agregar, avisa y deja el formulario vacío para el siguiente", async () => {
    const user = userEvent.setup();
    renderSection();

    await user.type(screen.getByLabelText("Nombre del local"), "Norte");
    await user.click(screen.getByRole("button", { name: "Agregar local" }));

    expect(await screen.findByText("Agregamos el local.")).toBeInTheDocument();
    expect(screen.getByLabelText("Nombre del local")).toHaveValue("");
    expect(screen.getByLabelText("Dirección (opcional)")).toHaveValue("");
  });

  it("el local nuevo aparece en la lista cuando el servidor vuelve a mandarla", async () => {
    const user = userEvent.setup();
    const { rerender } = renderSection([CENTRO]);
    expect(screen.queryByText("Norte")).not.toBeInTheDocument();

    await user.type(screen.getByLabelText("Nombre del local"), "Norte");
    await user.click(screen.getByRole("button", { name: "Agregar local" }));
    await screen.findByText("Agregamos el local.");
    // `revalidatePath` hace que Next vuelva a renderizar la página con la lista nueva.
    rerender(
      <LocationsSection
        organizationId={ORG}
        locations={[
          CENTRO,
          { id: "l-9", name: "Norte", address: null, status: "active" },
        ]}
      />,
    );

    const list = screen.getByRole("list", { name: "Locales" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    expect(within(list).getByText("Norte")).toBeInTheDocument();
  });

  it("el nombre repetido sale junto al campo, lo marca inválido y conserva lo escrito", async () => {
    vi.mocked(createLocation).mockResolvedValue({
      fieldErrors: {
        name: "Ya existe un local con ese nombre en este comercio.",
      },
    });
    const user = userEvent.setup();
    renderSection();

    await user.type(screen.getByLabelText("Nombre del local"), "centro");
    await user.type(screen.getByLabelText("Dirección (opcional)"), "Otra 1");
    await user.click(screen.getByRole("button", { name: "Agregar local" }));

    const name = screen.getByLabelText("Nombre del local");
    await waitFor(() => expect(name).toHaveAttribute("aria-invalid", "true"));
    expect(name).toHaveAccessibleDescription(
      "Ya existe un local con ese nombre en este comercio.",
    );
    expect(name).toHaveValue("centro");
    expect(screen.getByLabelText("Dirección (opcional)")).toHaveValue("Otra 1");
    expect(screen.queryByText("Agregamos el local.")).not.toBeInTheDocument();
  });

  it("un error general se muestra como aviso", async () => {
    vi.mocked(createLocation).mockResolvedValue({
      message: "No tenés permiso para hacer esto.",
    });
    const user = userEvent.setup();
    renderSection();

    await user.click(screen.getByRole("button", { name: "Agregar local" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "No tenés permiso para hacer esto.",
    );
  });

  it("mientras envía el botón queda deshabilitado con un Spinner", async () => {
    vi.mocked(createLocation).mockReturnValue(new Promise(() => {}));
    const user = userEvent.setup();
    renderSection();

    await user.click(screen.getByRole("button", { name: "Agregar local" }));

    const button = await screen.findByRole("button", { name: /Agregando/ });
    expect(button).toBeDisabled();
    await user.click(button);
    expect(createLocation).toHaveBeenCalledTimes(1);
  });
});
