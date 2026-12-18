import type { MessageKey } from "@nexus/i18n";
import { ApiRequestError, useMe } from "@nexus/services";

/** Whether the signed-in viewer holds `permission` (deny by default). */
export function useM53Permission(permission: string): boolean {
  const me = useMe();
  return me.data?.permissions.includes(permission) ?? false;
}

/**
 * Maps an M53 write error to a fixed message key.
 * Never echoes a learner name, id, out-pass reason, collector or room (V-7).
 */
export function m53ErrorKey(
  error: unknown,
  options?: { readonly allowOffline?: boolean; readonly conflictKey?: MessageKey },
): MessageKey {
  if (!options?.allowOffline && typeof navigator !== "undefined" && navigator.onLine === false) {
    return "m53.action.offline";
  }
  if (error instanceof ApiRequestError) {
    if (error.status === 409) return options?.conflictKey ?? "m53.action.conflict";
    if (error.status === 403) return "m53.action.forbidden";
    if (error.status === 404) return "m53.action.notFound";
    if (error.status === 422 || error.status === 400) return "m53.action.invalid";
  }
  return "m53.action.failed";
}

/** Extracts 422 field paths (and top-level segments) without echoing server message text. */
export function serverFieldPaths(error: unknown): ReadonlySet<string> {
  if (!(error instanceof ApiRequestError) || error.status !== 422) return new Set();
  const paths = new Set<string>();
  for (const detail of error.error.details ?? []) {
    if (!detail.path) continue;
    paths.add(detail.path);
    const root = detail.path.split(".")[0];
    if (root) paths.add(root);
  }
  return paths;
}
