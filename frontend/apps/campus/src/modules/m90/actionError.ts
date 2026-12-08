import type { MessageKey } from "@nexus/i18n";
import { ApiRequestError } from "@nexus/services";
import { useRef, useState, type RefObject } from "react";

function errorKey(error: unknown): MessageKey {
  if (error instanceof ApiRequestError) {
    if (error.offline) return "m90.action.offline";
    if (error.status === 409) return "m90.action.conflict";
    if (error.status === 422) return "m90.action.invalid";
    if (error.status === 404) return "m90.action.notFound";
    if (error.status === 403) return "m90.action.forbidden";
  }
  if (error instanceof Error && error.message === "Connect to save") return "m90.action.offline";
  return "common.error";
}

export function useM90Action(onlineOnly: boolean, online: boolean) {
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const [status, setStatus] = useState<MessageKey | null>(null);

  function clear() {
    setError(null);
    setStatus(null);
  }

  async function run(work: () => Promise<MessageKey>) {
    if (pending.current) return false;
    clear();
    if (onlineOnly && (!online || navigator.onLine === false)) {
      setError("m90.action.offline");
      return false;
    }
    pending.current = true;
    setBusy(true);
    try {
      setStatus(await work());
      return true;
    } catch (failure) {
      setError(errorKey(failure));
      return false;
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return { busy, pending, error, status, run, clear, setError };
}

export function useM90Dialog<Kind>(
  action: ReturnType<typeof useM90Action>,
  fallback: RefObject<HTMLElement>,
) {
  const [dialog, setDialog] = useState<Kind | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);

  function open(kind: Kind, button: HTMLButtonElement) {
    if (action.pending.current) return;
    trigger.current = button;
    action.clear();
    setDialog(kind);
  }

  function close(cancelled = false) {
    if (action.pending.current) return;
    if (cancelled) action.clear();
    setDialog(null);
    requestAnimationFrame(() => {
      if (trigger.current?.isConnected && !trigger.current.disabled) trigger.current.focus();
      else if (fallback.current?.isConnected) fallback.current.focus();
    });
  }

  return { dialog, open, close };
}
