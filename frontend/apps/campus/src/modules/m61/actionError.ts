import { useText, type MessageKey } from "@nexus/i18n";
import { ApiRequestError, useLearners, useMe, usePeople, useTenant } from "@nexus/services";
import { useMemo } from "react";

/** Whether the signed-in viewer holds `permission` (deny by default). */
export function useM61Permission(permission: string): boolean {
  const me = useMe();
  return me.data?.permissions.includes(permission) ?? false;
}

/** Whether the signed-in viewer holds any listed permission (deny by default). */
export function useM61AnyPermission(permissions: readonly string[]): boolean {
  const me = useMe();
  const held = me.data?.permissions;
  return held ? permissions.some((permission) => held.includes(permission)) : false;
}

/** Maps an M61 write error to a fixed message key; never echoes health text or server text (V-7). */
export function m61ErrorKey(
  error: unknown,
  options?: { readonly allowOffline?: boolean },
): MessageKey {
  if (!options?.allowOffline && typeof navigator !== "undefined" && navigator.onLine === false) {
    return "m61.action.offline";
  }
  if (error instanceof ApiRequestError) {
    if (error.status === 409) return "m61.action.conflict";
    if (error.status === 403) return "m61.action.forbidden";
    if (error.status === 404) return "m61.action.notFound";
    if (error.status === 422 || error.status === 400) return "m61.action.invalid";
  }
  return "m61.action.failed";
}

/** Maps an M61 health-file upload error to a fixed message key (never echoes file name, size, hash or server text, V-7). */
export function m61FileUploadErrorKey(error: unknown): MessageKey {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return "m61.action.offline";
  }
  if (error instanceof ApiRequestError) {
    if (error.status === 422) return "m61.file.checkFailed";
    if (error.status === 403) return "m61.action.forbidden";
    if (error.status === 404) return "m61.action.notFound";
    if (error.status === 409) return "m61.action.conflict";
    if (error.status === 400) return "m61.action.invalid";
  }
  if (error instanceof Error && error.message === "Connect to save") {
    return "m61.action.offline";
  }
  return "m61.file.uploadFailed";
}

/** Maps an M61 health-file open error to a fixed message key (no URL, file name or server text, V-7). */
export function m61FileOpenErrorKey(error: unknown): MessageKey {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return "m61.action.offline";
  }
  if (error instanceof ApiRequestError && (error.status === 403 || error.status === 404)) {
    return "m61.file.cannotOpen";
  }
  return "m61.file.cannotOpen";
}

/** Field paths reported by a 400 / 422 API error (paths only, never server messages). */
export function m61FieldPaths(error: unknown): ReadonlySet<string> {
  if (!(error instanceof ApiRequestError) || (error.status !== 422 && error.status !== 400)) {
    return new Set();
  }
  return new Set((error.error.details ?? []).map((detail) => detail.path));
}

/** Learner options (by `learner.id` and `learner.roleProfileId`) for M61 write modals. */
export function useLearnerPickerData() {
  const t = useText();
  const learners = useLearners();
  const people = usePeople();
  return useMemo(() => {
    const byPerson = new Map<string, string>();
    for (const p of people.data?.items ?? []) byPerson.set(p.id, p.preferredName ?? p.legalName);
    const items = learners.data?.items ?? [];
    return {
      byId: items.map((l) => ({
        value: l.id,
        label: byPerson.get(l.personId) ?? t("m61.patient.learner"),
      })),
      byProfile: items.map((l) => ({
        value: l.roleProfileId,
        label: byPerson.get(l.personId) ?? t("m61.patient.learner"),
      })),
      roleProfileById: new Map(items.map((l) => [l.id, l.roleProfileId])),
    };
  }, [learners.data, people.data, t]);
}

/** Campus options from the signed-in tenant for M61 write modals. */
export function useCampusOptions() {
  const tenant = useTenant();
  const campuses = tenant.data?.campuses ?? [];
  return {
    firstId: campuses[0]?.id ?? "",
    options: campuses.map((c) => ({ value: c.id, label: c.name })),
  };
}
