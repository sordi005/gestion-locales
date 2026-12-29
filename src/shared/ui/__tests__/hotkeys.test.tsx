import { fireEvent, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { Hotkeys } from "../hotkeys";

type Action = "search" | "more" | "remove" | "unconnected";
const KEYS: Record<string, Action> = {
  F2: "search",
  "+": "more",
  Delete: "remove",
  F4: "unconnected",
};
const actions = { search: vi.fn(), more: vi.fn(), remove: vi.fn() };

function Page({ modal = false }: { readonly modal?: boolean }) {
  const main = useRef<HTMLInputElement>(null);
  return (
    <>
      <input aria-label="principal" ref={main} />
      <input aria-label="otro" />
      <button type="button">botón</button>
      {modal ? <div role="dialog" data-state="open" /> : null}
      <Hotkeys<Action>
        resolve={(event) => KEYS[event.key] ?? null}
        actions={actions}
        mainField={main}
        onlyWhenEmpty={["remove"]}
        inOtherFields={["search"]}
        repeatable={["more"]}
      />
    </>
  );
}

/** `true` si la tecla quedó libre para el navegador. */
const press = (label: string | Element, key: string, init = {}) =>
  fireEvent.keyDown(
    typeof label === "string" ? screen.getByLabelText(label) : label,
    { key, ...init },
  );

beforeEach(() => vi.clearAllMocks());

describe("Hotkeys", () => {
  it("en el campo principal corren todos y la tecla no se escribe", () => {
    render(<Page />);
    expect(press("principal", "+")).toBe(false);
    expect(press("principal", "F2")).toBe(false);
    expect(actions.more).toHaveBeenCalledOnce();
    expect(actions.search).toHaveBeenCalledOnce();
  });

  it("los que borran texto corren solo con el campo principal vacío", () => {
    render(<Page />);
    fireEvent.change(screen.getByLabelText("principal"), {
      target: { value: "77" },
    });
    expect(press("principal", "Delete")).toBe(true);
    expect(actions.remove).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("principal"), {
      target: { value: "" },
    });
    expect(press("principal", "Delete")).toBe(false);
    expect(actions.remove).toHaveBeenCalledOnce();
  });

  it("en otro campo de texto, solo los permitidos", () => {
    render(<Page />);
    expect(press("otro", "+")).toBe(true);
    expect(press("otro", "F2")).toBe(false);
    expect(actions.more).not.toHaveBeenCalled();
    expect(actions.search).toHaveBeenCalledOnce();
  });

  it("con el foco en un botón corren", () => {
    render(<Page />);
    press(screen.getByRole("button"), "+");
    expect(actions.more).toHaveBeenCalledOnce();
  });

  it("con un diálogo abierto no corre ninguno", () => {
    render(<Page modal />);
    expect(press("principal", "F2")).toBe(true);
    expect(actions.search).not.toHaveBeenCalled();
  });

  it("no bloquea una tecla que no es atajo ni una sin acción conectada", () => {
    render(<Page />);
    expect(press("principal", "a")).toBe(true);
    expect(press("principal", "F4")).toBe(true);
  });

  it("respeta lo que otro ya atendió y lo que se está componiendo", () => {
    render(<Page />);
    const stop = (event: Event) => event.preventDefault();
    document.addEventListener("keydown", stop);
    press("principal", "+");
    document.removeEventListener("keydown", stop);
    press("principal", "+", { isComposing: true });
    expect(actions.more).not.toHaveBeenCalled();
  });

  it("dejar apretada la tecla repite solo los que se pueden repetir", () => {
    render(<Page />);
    press("principal", "+", { repeat: true });
    expect(press("principal", "Delete", { repeat: true })).toBe(false);
    expect(actions.more).toHaveBeenCalledOnce();
    expect(actions.remove).not.toHaveBeenCalled();
  });

  it("al desmontar deja de escuchar", () => {
    const { unmount } = render(<Page />);
    unmount();
    fireEvent.keyDown(document.body, { key: "F2" });
    expect(actions.search).not.toHaveBeenCalled();
  });
});
