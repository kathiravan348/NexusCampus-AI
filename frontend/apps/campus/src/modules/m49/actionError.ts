import type { MessageKey } from "@nexus/i18n";
import { ApiRequestError, useMe } from "@nexus/services";

/** Maps an M49 write error to a fixed message key; never echoes server text or user input (V-7). */
export function m49ErrorKey(
  error: unknown,
  conflict: MessageKey,
  options?: { readonly allowOffline?: boolean },
): MessageKey {
  if (!options?.allowOffline && typeof navigator !== "undefined" && navigator.onLine === false) {
    return "m49.action.offline";
  }
  if (error instanceof ApiRequestError) {
    if (error.status === 409) return conflict;
    if (error.status === 403) return "m49.action.forbidden";
    if (error.status === 404) return "m49.action.notFound";
    if (error.status === 422 || error.status === 400) return "m49.action.invalid";
  }
  return "m49.action.failed";
}

/** Whether the signed-in viewer holds `permission` (deny by default). */
export function useM49Permission(permission: string): boolean {
  const me = useMe();
  return me.data?.permissions.includes(permission) ?? false;
}
