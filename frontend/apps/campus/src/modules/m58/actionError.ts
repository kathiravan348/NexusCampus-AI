import { formatDateTime, isPseudoLocale, SOURCE_LOCALE, type MessageKey } from "@nexus/i18n";
import { ApiRequestError } from "@nexus/services";
import { useRef, useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";

export function useDateTime() {
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  return { safeLocale, dt: (iso: string) => formatDateTime(iso, { locale: safeLocale, timeZone }) };
}

export function accessDenied(error: unknown) {
  return error instanceof ApiRequestError && [401, 403, 404].includes(error.status);
}

export function focusInvalidField(
  form: HTMLFormElement,
  issues: readonly { path: readonly PropertyKey[] }[],
  nameFor: (path: readonly PropertyKey[]) => string,
) {
  for (const { path } of issues) {
    const name = nameFor(path);
    const element = form.elements.namedItem(name);
    if (element instanceof HTMLElement) {
      requestAnimationFrame(() => element.focus());
      return name;
    }
  }
  return null;
}

function errorKey(cause: unknown): MessageKey {
  if (!navigator.onLine) return "m58.action.offline";
  if (cause instanceof ApiRequestError) {
    if (cause.status === 409) return "m58.action.conflict";
    if (cause.status === 422) return "m58.action.invalid";
    if (cause.status === 403) return "m58.action.forbidden";
    if (cause.status === 404) return "m58.action.notFound";
  }
  return "common.error";
}

export function useProcurementWrite() {
  const online = useOnline();
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);

  async function save(action: () => Promise<void>) {
    if (inFlight.current) return;
    if (!online || !navigator.onLine) {
      setError("m58.action.offline");
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (cause) {
      setError(errorKey(cause));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return { online, busy, error, setError, save };
}
