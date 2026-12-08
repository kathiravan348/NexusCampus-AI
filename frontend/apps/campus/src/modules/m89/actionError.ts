import type { MessageKey } from "@nexus/i18n";
import { ApiRequestError } from "@nexus/services";

export function m89ErrorKey(error: unknown): MessageKey {
  if (error instanceof ApiRequestError) {
    if (error.status === 409) return "m89.action.conflict";
    if (error.status === 422) return "m89.action.invalid";
    if (error.status === 404) return "m89.action.notFound";
    if (error.status === 403) return "m89.action.forbidden";
  }
  return "common.error";
}
