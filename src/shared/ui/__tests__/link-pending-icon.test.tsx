import { render, screen } from "@testing-library/react";
import { PlusIcon } from "lucide-react";
import { useLinkStatus } from "next/link";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LinkPendingIcon } from "../link-pending-icon";

vi.mock("next/link", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/link")>()),
  useLinkStatus: vi.fn(() => ({ pending: false })),
}));

afterEach(() => {
  vi.mocked(useLinkStatus).mockReturnValue({ pending: false });
});

describe("LinkPendingIcon", () => {
  it("en reposo muestra el ícono propio y no anuncia nada", () => {
    const { container } = render(
      <a href="/x">
        <LinkPendingIcon icon={<PlusIcon data-testid="idle" />} />
        Nueva
      </a>,
    );

    expect(screen.getByTestId("idle")).toBeInTheDocument();
    expect(container.querySelector("[data-slot=link-pending]")).toBeNull();
    expect(screen.getByRole("link")).toHaveAccessibleName("Nueva");
  });

  it("mientras la navegación espera, cambia el ícono por la ruedita y el nombre empieza con 'Abriendo…'", () => {
    vi.mocked(useLinkStatus).mockReturnValue({ pending: true });

    const { container } = render(
      <a href="/x">
        <LinkPendingIcon icon={<PlusIcon data-testid="idle" />} />
        Nueva
      </a>,
    );

    expect(screen.queryByTestId("idle")).toBeNull();
    const spinner = container.querySelector("[data-slot=link-pending]");
    expect(spinner).not.toBeNull();
    expect(spinner).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByRole("link")).toHaveAccessibleName("Abriendo… Nueva");
  });
});
