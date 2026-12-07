import { formatNumber, type MessageKey } from "@nexus/i18n";
import { ApiRequestError, useMe } from "@nexus/services";

/** Maps an M47 write error to a fixed message key; never echoes server text or user input (V-7). */
export function m47ErrorKey(error: unknown, conflict: MessageKey): MessageKey {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return "m47.action.offline";
  if (error instanceof ApiRequestError) {
    if (error.status === 409) return conflict;
    if (error.status === 403) return "m47.action.forbidden";
    if (error.status === 404) return "m47.action.notFound";
    if (error.status === 422 || error.status === 400) return "m47.action.invalid";
  }
  return "m47.action.failed";
}

/** Whether the signed-in viewer holds `permission` (deny by default). */
export function useM47Permission(permission: string): boolean {
  const me = useMe();
  return me.data?.permissions.includes(permission) ?? false;
}

/** Formats an applicant CV byte size into a localised B / KB / MB message key + value. */
export function cvSizeMessage(
  bytes: number,
  locale: string,
): { readonly key: MessageKey; readonly value: string } {
  if (bytes < 1024) return { key: "m47.cv.bytes", value: formatNumber(bytes, locale) };
  if (bytes < 1024 * 1024) {
    return { key: "m47.cv.kilobytes", value: formatNumber(Math.round(bytes / 1024), locale) };
  }
  return {
    key: "m47.cv.megabytes",
    value: formatNumber(bytes / (1024 * 1024), locale, { maximumFractionDigits: 1 }),
  };
}
