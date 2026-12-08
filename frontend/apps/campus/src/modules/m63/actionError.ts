import type { MessageKey } from "@nexus/i18n";
import { ApiRequestError } from "@nexus/services";

export function m63ErrorKey(error: unknown): MessageKey {
  if (
    navigator.onLine === false ||
    (error instanceof Error && error.message === "Connect to save") ||
    (error instanceof ApiRequestError && error.offline)
  ) {
    return "m63.action.offline";
  }
  if (error instanceof ApiRequestError) {
    if (error.status === 409) return "m63.action.conflict";
    if (error.status === 422 || error.status === 400) return "m63.action.invalid";
    if (error.status === 403) return "m63.action.forbidden";
    if (error.status === 404) return "m63.action.notFound";
  }
  return "m63.action.failed";
}
