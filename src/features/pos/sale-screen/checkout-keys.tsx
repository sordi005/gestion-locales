"use client";

import { useEffect, useRef } from "react";
import type { RefObject } from "react";

import type { PaymentMethod } from "@/features/payments";
import { Hotkeys } from "@/shared/ui/hotkeys";

import { paymentMethodSlots, resolveHotkey } from "../domain/hotkeys";
import { useIgnoredReadings } from "./use-ignored-readings";

/**
 * Un lector escribe con menos de 30 ms entre teclas. Un dígito elige el medio recién
 * pasado este tiempo sin otra tecla: una persona no lo nota (C-20, D9).
 */
const LONE_KEY_MS = 60;

/** Con el foco en un botón, `Enter` es de ese botón. */
function isOnButton(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest("button, a") !== null;
}

const NO_FIELD: RefObject<HTMLInputElement | null> = { current: null };

/** El teclado del cobro. En un campo, los dígitos son del campo. */
export function CheckoutKeys({
  panel,
  methods,
  onMethod,
  onConfirm,
  onBack,
  onHelp,
  onReading,
}: {
  readonly panel: RefObject<HTMLElement | null>;
  readonly methods: readonly PaymentMethod[];
  readonly onMethod: (method: PaymentMethod) => void;
  readonly onConfirm: () => void;
  readonly onBack: () => void;
  readonly onHelp: () => void;
  readonly onReading: () => void;
}) {
  const latestMethod = useRef(onMethod);
  useEffect(() => {
    latestMethod.current = onMethod;
  });
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const lastDigitAt = useRef(-Infinity);
  useEffect(() => () => clearTimeout(timer.current), []);

  useIgnoredReadings(panel, () => {
    clearTimeout(timer.current);
    onReading();
  });

  /** Llegó pegada a un dígito: la mandó un lector, no una persona. */
  const followsDigit = () =>
    performance.now() - lastDigitAt.current < LONE_KEY_MS;

  const actions: Record<string, () => void> = {
    confirm: () => {
      if (followsDigit()) return clearTimeout(timer.current);
      onConfirm();
    },
    back_to_cart: onBack,
    show_help: onHelp,
  };
  for (const { slot, methodId } of paymentMethodSlots(methods)) {
    const method = methods.find((m) => m.id === methodId);
    if (method === undefined) continue;
    actions[`method_${slot}`] = () => {
      const isBurst = followsDigit();
      lastDigitAt.current = performance.now();
      clearTimeout(timer.current);
      if (isBurst) return;
      timer.current = setTimeout(
        () => latestMethod.current(method),
        LONE_KEY_MS,
      );
    };
  }

  return (
    <Hotkeys<string>
      resolve={(event) => {
        const command = resolveHotkey(event, "checkout");
        if (command === null) return null;
        if (command.action === "select_method") return `method_${command.slot}`;
        return command.action === "confirm" && isOnButton(event.target)
          ? null
          : command.action;
      }}
      actions={actions}
      mainField={NO_FIELD}
      onlyWhenEmpty={[]}
      inOtherFields={[]}
      repeatable={[]}
    />
  );
}
