import type { MessageKey } from "@nexus/i18n";
import { ApiRequestError } from "@nexus/services";

export function m51ErrorKey(
  error: unknown,
  conflict: MessageKey = "m51.action.conflict",
  allowOffline = false,
): MessageKey {
  if (!allowOffline && navigator.onLine === false) return "m51.action.offline";
  if (error instanceof ApiRequestError) {
    if (error.status === 409) return conflict;
    if (error.status === 422 || error.status === 400) return "m51.action.invalid";
    if (error.status === 403) return "m51.action.forbidden";
    if (error.status === 404) return "m51.action.notFound";
  }
  return "m51.action.failed";
}
