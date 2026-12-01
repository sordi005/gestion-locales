import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createOrganization } from "../../actions";
import { OrganizationForm } from "../organization-form";

// Spec platform-admin-area "Listado y alta de organizaciones": el formulario pide
// nombre, slug y zona horaria; el slug se sugiere a partir del nombre (minúsculas,
// sin acentos, guiones simples) y es editable; los errores salen en castellano junto
// al campo. La acción está simulada: la validación real vive en `actions.ts`.

vi.mock("../../actions", () => ({ createOrganization: vi.fn() }));

beforeEach(() => {
  vi.mocked(createOrganization).mockReset().mockResolvedValue({});
});

function submittedFormData(): FormData {
  const call = vi.mocked(createOrganization).mock.calls[0];
  if (call === undefined) throw new Error("la acción no se llamó");
  return call[1];
}

describe("OrganizationForm", () => {
  it("muestra nombre, slug y zona horaria con Mendoza por defecto", () => {
    render(<OrganizationForm />);

    expect(screen.getByLabelText("Nombre del comercio")).toHaveValue("");
    expect(screen.getByLabelText("Slug")).toHaveValue("");
    expect(
      screen.getByRole("combobox", { name: "Zona horaria" }),
    ).toHaveTextContent("Mendoza");
    expect(
      screen.getByRole("button", { name: "Crear organización" }),
    ).toBeEnabled();
  });

  it.each([
    ["  Almacén  Doña Rosa ", "almacen-dona-rosa"],
    ["Kiosco El Sol", "kiosco-el-sol"],
    ["¡Súper 24 hs!", "super-24-hs"],
  ])("sugiere el slug de %j → %s", async (name, slug) => {
    const user = userEvent.setup();
    render(<OrganizationForm />);

    await user.type(screen.getByLabelText("Nombre del comercio"), name);

    expect(screen.getByLabelText("Slug")).toHaveValue(slug);
  });

  it("si la persona edita el slug, deja de seguir al nombre", async () => {
    const user = userEvent.setup();
    render(<OrganizationForm />);
    const name = screen.getByLabelText("Nombre del comercio");
    const slug = screen.getByLabelText("Slug");

    await user.type(name, "Kiosco");
    await user.clear(slug);
    await user.type(slug, "el-kiosco");
    await user.type(name, " Sol");

    expect(slug).toHaveValue("el-kiosco");
  });

  it("si se vacía el slug, vuelve a sugerirse desde el nombre", async () => {
    const user = userEvent.setup();
    render(<OrganizationForm />);
    const name = screen.getByLabelText("Nombre del comercio");
    const slug = screen.getByLabelText("Slug");

    await user.type(name, "Kiosco");
    await user.clear(slug);
    await user.type(name, " Sol");

    expect(slug).toHaveValue("kiosco-sol");
  });

  it("manda nombre, slug y zona (la elegida) a la acción", async () => {
    const user = userEvent.setup();
    render(<OrganizationForm />);

    await user.type(screen.getByLabelText("Nombre del comercio"), "Kiosco Sol");
    await user.click(screen.getByRole("combobox", { name: "Zona horaria" }));
    await user.click(await screen.findByRole("option", { name: "San Juan" }));
    await user.click(
      screen.getByRole("button", { name: "Crear organización" }),
    );

    await waitFor(() => expect(createOrganization).toHaveBeenCalledTimes(1));
    const data = submittedFormData();
    expect(data.get("name")).toBe("Kiosco Sol");
    expect(data.get("slug")).toBe("kiosco-sol");
    expect(data.get("timezone")).toBe("America/Argentina/San_Juan");
  });

  it("sin tocar la zona manda Mendoza", async () => {
    const user = userEvent.setup();
    render(<OrganizationForm />);

    await user.click(
      screen.getByRole("button", { name: "Crear organización" }),
    );

    await waitFor(() => expect(createOrganization).toHaveBeenCalledTimes(1));
    expect(submittedFormData().get("timezone")).toBe(
      "America/Argentina/Mendoza",
    );
  });

  it.each([
    ["name", "Nombre del comercio", "Escribí el nombre del comercio."],
    ["slug", "Slug", "Ese slug ya está en uso."],
  ])(
    "el error del campo %s sale en castellano junto al campo y lo marca inválido",
    async (field, label, message) => {
      vi.mocked(createOrganization).mockResolvedValue({
        fieldErrors: { [field]: message },
      });
      const user = userEvent.setup();
      render(<OrganizationForm />);

      await user.click(
        screen.getByRole("button", { name: "Crear organización" }),
      );

      const input = await screen.findByLabelText(label);
      await waitFor(() =>
        expect(input).toHaveAttribute("aria-invalid", "true"),
      );
      expect(input).toHaveAccessibleDescription(
        expect.stringContaining(message),
      );
    },
  );

  it("después de un error conserva lo que la persona escribió (no se resetea)", async () => {
    vi.mocked(createOrganization).mockResolvedValue({
      fieldErrors: { slug: "Ese slug ya está en uso." },
    });
    const user = userEvent.setup();
    render(<OrganizationForm />);

    await user.type(screen.getByLabelText("Nombre del comercio"), "Kiosco Sol");
    await user.click(screen.getByRole("combobox", { name: "Zona horaria" }));
    await user.click(await screen.findByRole("option", { name: "Salta" }));
    await user.click(
      screen.getByRole("button", { name: "Crear organización" }),
    );

    await screen.findByText("Ese slug ya está en uso.");
    expect(screen.getByLabelText("Nombre del comercio")).toHaveValue(
      "Kiosco Sol",
    );
    expect(screen.getByLabelText("Slug")).toHaveValue("kiosco-sol");
    expect(
      screen.getByRole("combobox", { name: "Zona horaria" }),
    ).toHaveTextContent("Salta");
  });

  it("un error general (sin campo) se muestra como aviso", async () => {
    vi.mocked(createOrganization).mockResolvedValue({
      message: "No tenés permiso para hacer esto.",
    });
    const user = userEvent.setup();
    render(<OrganizationForm />);

    await user.click(
      screen.getByRole("button", { name: "Crear organización" }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "No tenés permiso para hacer esto.",
    );
  });

  it("mientras envía, el botón queda deshabilitado con un Spinner (sin doble envío)", async () => {
    let finish: (value: Record<string, never>) => void = () => {};
    vi.mocked(createOrganization).mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const user = userEvent.setup();
    render(<OrganizationForm />);

    await user.click(
      screen.getByRole("button", { name: "Crear organización" }),
    );

    const button = await screen.findByRole("button", { name: /Creando/ });
    expect(button).toBeDisabled();
    expect(screen.getByRole("status", { name: "Creando" })).toBeInTheDocument();
    await user.click(button);
    expect(createOrganization).toHaveBeenCalledTimes(1);
    finish({});
  });
});
