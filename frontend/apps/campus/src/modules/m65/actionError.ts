import type { MessageKey } from "@nexus/i18n";
import { ApiRequestError, useMe } from "@nexus/services";

/** Whether the signed-in viewer holds `permission` (deny by default). */
export function useM65Permission(permission: string): boolean {
  const me = useMe();
  return me.data?.permissions.includes(permission) ?? false;
}

/** True when an M65 write failed with HTTP 409 conflict. */
export function isConflictError(error: unknown): boolean {
  return error instanceof ApiRequestError && error.status === 409;
}

/**
 * Maps an M65 write error to a fixed message key.
 * Never echoes server text, learner names/ids, fitness values, notes or scores (V-7).
 */
export function m65ErrorKey(
  error: unknown,
  options?: { readonly allowOffline?: boolean; readonly conflictKey?: MessageKey },
): MessageKey {
  if (!options?.allowOffline && typeof navigator !== "undefined" && navigator.onLine === false) {
    return "m65.action.offline";
  }
  if (error instanceof ApiRequestError) {
    if (error.status === 409) return options?.conflictKey ?? "m65.action.conflict";
    if (error.status === 403) return "m65.action.forbidden";
    if (error.status === 404) return "m65.action.notFound";
    if (error.status === 422 || error.status === 400) return "m65.action.invalid";
  }
  return "m65.action.failed";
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

const pad2 = (n: number) => String(n).padStart(2, "0");

/** Formats a UTC ISO-8601 timestamp as a `datetime-local` value (`YYYY-MM-DDTHH:mm`). */
export function utcToLocalDateTime(utc: string): string {
  const d = new Date(utc);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** Parses a `datetime-local` value (`YYYY-MM-DDTHH:mm`) to a UTC ISO-8601 string (`Z`). */
export function localDateTimeToUtc(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}
