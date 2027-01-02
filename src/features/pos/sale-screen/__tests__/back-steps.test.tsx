import { act, renderHook, waitFor } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useBackSteps } from "../use-back-steps";

// El historial de verdad de jsdom: `back()` contesta después, como en el navegador.

beforeEach(() => {
  window.history.pushState({ page: "vender" }, "");
});

const landed = () =>
  act(
    () =>
      new Promise<void>((resolve) => {
        window.addEventListener("popstate", () => setTimeout(resolve, 0), {
          once: true,
        });
      }),
  );
const pressBack = async () => {
  window.history.back();
  await landed();
};
const isVender = () => window.history.state?.page === "vender";

/** Como el cobro: cada paso atrás baja uno, salvo que la pantalla lo ignore. */
function setup(initial: number, { ignoresBack = false } = {}) {
  const onBack = vi.fn();
  const hook = renderHook(() => {
    const [steps, setSteps] = useState(initial);
    useBackSteps(steps, () => {
      onBack();
      if (!ignoresBack) setSteps((now) => now - 1);
    });
    return setSteps;
  });
  const go = (steps: number) => act(() => hook.result.current(steps));
  return { onBack, go, unmount: hook.unmount };
}

describe("useBackSteps", () => {
  it("en el carrito no toca el historial", () => {
    const before = window.history.length;
    setup(0);
    expect(window.history.length).toBe(before);
    expect(isVender()).toBe(true);
  });

  it("cada atrás es un paso", async () => {
    const { onBack, go } = setup(0);
    go(1);
    go(2);
    await pressBack();
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(isVender()).toBe(false);
    await pressBack();
    expect(onBack).toHaveBeenCalledTimes(2);
    expect(isVender()).toBe(true);
  });

  it("si el paso se deshace en la pantalla, descarta lo que sobra sin avisar", async () => {
    const { onBack, go } = setup(0);
    go(3);
    go(0);
    await landed();
    expect(isVender()).toBe(true);
    expect(onBack).not.toHaveBeenCalled();
  });

  it("si cambia mientras descarta, termina donde corresponde", async () => {
    const { onBack, go } = setup(0);
    go(3);
    go(0);
    go(1);
    await landed();
    expect(isVender()).toBe(false);
    await pressBack();
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(isVender()).toBe(true);
  });

  it("un atrás que la pantalla ignora no la deja sin protección", async () => {
    const { onBack } = setup(1, { ignoresBack: true });
    await pressBack();
    expect(onBack).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(isVender()).toBe(false));
  });

  it("adelante no vuelve a un cobro que ya se dejó", async () => {
    const { onBack, go } = setup(0);
    go(1);
    await pressBack();
    window.history.forward();
    await landed();
    await waitFor(() => expect(isVender()).toBe(true));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("al abrir con pasos de antes de recargar, los descarta", async () => {
    setup(2).unmount();
    expect(isVender()).toBe(false);
    setup(0);
    await landed();
    expect(isVender()).toBe(true);
  });
});
