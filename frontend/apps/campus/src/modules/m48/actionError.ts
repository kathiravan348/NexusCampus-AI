import type { MessageKey } from "@nexus/i18n";
import { ApiRequestError, useMe } from "@nexus/services";

/** Maps an M48 write or file-link error to a fixed message key; never echoes server text (V-7). */
export function m48ErrorKey(error: unknown, conflict: MessageKey): MessageKey {
  if (
    (typeof navigator !== "undefined" && navigator.onLine === false) ||
    error instanceof TypeError ||
    (error instanceof ApiRequestError && error.offline)
  ) {
    return "m48.action.offline";
  }
  if (error instanceof ApiRequestError) {
    if (error.status === 409) return conflict;
    if (error.status === 403) return "m48.action.forbidden";
    if (error.status === 404) return "m48.action.notFound";
    if (error.status === 422 || error.status === 400) return "m48.action.invalid";
  }
  return "m48.action.failed";
}

/** Whether the signed-in viewer holds `permission` (deny by default). */
export function useM48Permission(permission: string): boolean {
  const me = useMe();
  return me.data?.permissions.includes(permission) ?? false;
}
