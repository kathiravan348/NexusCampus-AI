import type { MessageKey } from "@nexus/i18n";
import { ApiRequestError } from "@nexus/services";
import { useRef, useState, type RefObject } from "react";

export function actionError(error: unknown): MessageKey {
  if (error instanceof ApiRequestError) {
    if (error.offline) return "m71.action.offline";
    if (error.status === 403) return "m71.action.forbidden";
    if (error.status === 404) return "m71.action.notFound";
    if (error.status === 409) return "m71.action.conflict";
    if (error.status === 422) return "m71.action.invalid";
  }
  return error instanceof Error && error.message === "Connect to save"
    ? "m71.action.offline"
    : "common.error";
}

export const formValue = (data: FormData, field: string) => String(data.get(field) ?? "").trim();

export function useResearchDialog<Kind>(online: boolean, fallback: RefObject<HTMLElement>) {
  const [kind, setKind] = useState<Kind | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const [status, setStatus] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const trigger = useRef<HTMLButtonElement | null>(null);

  function open(next: Kind, button: HTMLButtonElement) {
    if (!online || pending.current) return;
    trigger.current = button;
    setError(null);
    setStatus(null);
    setKind(next);
  }

  function close() {
    if (pending.current) return;
    setKind(null);
    setError(null);
    requestAnimationFrame(() => {
      const button = trigger.current;
      if (button?.isConnected && !button.disabled) button.focus();
      else if (fallback.current?.isConnected) fallback.current.focus();
    });
  }

  async function save(work: () => Promise<unknown>, success: MessageKey) {
    if (pending.current) return;
    if (!online || navigator.onLine === false) {
      setError("m71.action.offline");
      return;
    }
    pending.current = true;
    setBusy(true);
    setError(null);
    try {
      await work();
      setStatus(success);
      pending.current = false;
      close();
    } catch (failure) {
      setError(actionError(failure));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return { kind, open, close, busy, error, setError, status, save };
}
