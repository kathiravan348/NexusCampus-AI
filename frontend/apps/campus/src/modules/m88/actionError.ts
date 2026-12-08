import type { MessageKey } from "@nexus/i18n";
import { ApiRequestError } from "@nexus/services";
import { useRef, useState, type RefObject } from "react";

function errorKey(error: unknown): MessageKey {
  if (error instanceof ApiRequestError) {
    if (error.offline) return "m88.action.offline";
    if (error.status === 409) return "m88.action.conflict";
    if (error.status === 422) return "m88.action.invalid";
    if (error.status === 404) return "m88.action.notFound";
    if (error.status === 403) return "m88.action.forbidden";
  }
  if (error instanceof Error && error.message === "Connect to save") return "m88.action.offline";
  return "common.error";
}

export function useM88Action(online: boolean) {
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const [status, setStatus] = useState<MessageKey | null>(null);

  function clear() {
    setError(null);
    setStatus(null);
  }

  async function run(work: () => Promise<unknown>, success: MessageKey) {
    if (pending.current) return false;
    clear();
    if (!online || navigator.onLine === false) {
      setError("m88.action.offline");
      return false;
    }
    pending.current = true;
    setBusy(true);
    try {
      await work();
      setStatus(success);
      return true;
    } catch (failure) {
      setError(errorKey(failure));
      return false;
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return { busy, pending, error, status, run, clear };
}

export function restoreM88Focus(trigger: HTMLButtonElement | null, fallback: HTMLElement | null) {
  requestAnimationFrame(() => {
    if (trigger?.isConnected && !trigger.disabled) trigger.focus();
    else if (fallback?.isConnected) fallback.focus();
  });
}

export function useM88Dialog<Kind>(
  action: ReturnType<typeof useM88Action>,
  focusTarget: RefObject<HTMLElement>,
) {
  const [dialog, setDialog] = useState<Kind | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);

  function open(kind: Kind, button: HTMLButtonElement) {
    if (action.pending.current) return;
    trigger.current = button;
    action.clear();
    setDialog(kind);
  }

  function close(clearStatus: boolean) {
    if (action.pending.current) return;
    if (clearStatus) action.clear();
    setDialog(null);
    restoreM88Focus(trigger.current, focusTarget.current);
  }

  return { dialog, open, cancel: () => close(true), closeAfterSave: () => close(false) };
}
