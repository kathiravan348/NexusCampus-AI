import type { MessageKey } from "@nexus/i18n";
import { ApiRequestError, useMe } from "@nexus/services";

/** Whether the signed-in viewer holds `permission` (deny by default). */
export function useM52Permission(permission: string): boolean {
  const me = useMe();
  return me.data?.permissions.includes(permission) ?? false;
}

/** True when an M52 write failed with HTTP 409 conflict. */
export function isConflictError(error: unknown): boolean {
  return error instanceof ApiRequestError && error.status === 409;
}

/**
 * Maps an M52 write error to a fixed message key.
 * Never echoes server text, learner names/ids, stop names, messages or coordinates (V-7).
 */
export function m52ErrorKey(
  error: unknown,
  options?: { readonly allowOffline?: boolean; readonly conflictKey?: MessageKey },
): MessageKey {
  if (!options?.allowOffline && typeof navigator !== "undefined" && navigator.onLine === false) {
    return "m52.action.offline";
  }
  if (error instanceof ApiRequestError) {
    if (error.status === 409) return options?.conflictKey ?? "m52.action.conflict";
    if (error.status === 403) return "m52.action.forbidden";
    if (error.status === 404) return "m52.action.notFound";
    if (error.status === 422 || error.status === 400) return "m52.action.invalid";
  }
  return "m52.action.failed";
}

/** Extracts 422 field paths from an `ApiRequestError` without echoing server message text. */
export function serverFieldPaths(error: unknown): ReadonlySet<string> {
  if (!(error instanceof ApiRequestError) || error.status !== 422) return new Set();
  return new Set((error.error.details ?? []).map((detail) => detail.path));
}

/** Today's calendar date (`YYYY-MM-DD`) in `timeZone`. */
export function todayIsoDate(timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}
