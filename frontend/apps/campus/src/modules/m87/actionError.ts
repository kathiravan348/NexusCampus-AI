import type { MessageKey } from "@nexus/i18n";
import { ApiRequestError } from "@nexus/services";
import { useRef, useState } from "react";

export function m87ErrorKey(error: unknown): MessageKey {
  if (error instanceof ApiRequestError) {
    if (error.offline) return "m87.action.offline";
    if (error.status === 409) return "m87.action.conflict";
    if (error.status === 422) return "m87.action.invalid";
    if (error.status === 404) return "m87.action.notFound";
    if (error.status === 403) return "m87.action.forbidden";
  }
  if (error instanceof Error && error.message === "Connect to save") return "m87.action.offline";
  return "common.error";
}

export function useAidAction(online: boolean) {
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const [status, setStatus] = useState<MessageKey | null>(null);

  async function run(work: () => Promise<unknown>, success: MessageKey) {
    if (pending.current) return false;
    setStatus(null);
    if (!online || navigator.onLine === false) {
      setError("m87.action.offline");
      return false;
    }
    pending.current = true;
    setBusy(true);
    setError(null);
    try {
      await work();
      setStatus(success);
      return true;
    } catch (failure) {
      setError(m87ErrorKey(failure));
      return false;
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  function clear() {
    setError(null);
    setStatus(null);
  }

  return { busy, pending, error, status, run, clear };
}

export function restoreAidFocus(trigger: HTMLButtonElement | null, fallback: HTMLElement | null) {
  requestAnimationFrame(() => {
    if (trigger?.isConnected && !trigger.disabled) trigger.focus();
    else if (fallback?.isConnected) fallback.focus();
  });
}
