import { useText, type MessageKey } from "@nexus/i18n";
import { ApiRequestError, useLearners, useMe, usePeople, useSession } from "@nexus/services";
import { useMemo } from "react";

/** Whether the signed-in viewer holds `permission` (deny by default). */
export function useM62Permission(permission: string): boolean {
  const me = useMe();
  return me.data?.permissions.includes(permission) ?? false;
}

/** Active staff profile id of the signed-in user in the current tenant, or `null`. */
export function useOwnStaffProfileId(): string | null {
  const me = useMe();
  const tenantId = useSession().session?.tenantId;
  return (
    me.data?.roleProfiles.find(
      (p) => p.tenantId === tenantId && p.kind === "staff" && p.status === "active",
    )?.id ?? null
  );
}

/** Resolves a staff profile id to the viewer's own display name or a fixed fallback (V-7). */
export function useM62StaffName(): (staffProfileId: string) => string {
  const t = useText();
  const me = useMe();
  const tenantId = useSession().session?.tenantId;
  return (staffProfileId: string) => {
    const own = me.data?.roleProfiles.some(
      (p) => p.tenantId === tenantId && p.id === staffProfileId,
    );
    if (own && me.data) return me.data.person.preferredName ?? me.data.person.legalName;
    return t("m62.staff.unknown");
  };
}

/** Maps an M62 write error to a fixed message key; never echoes sealed or server text (V-7). */
export function m62ErrorKey(
  error: unknown,
  options?: { readonly allowOffline?: boolean },
): MessageKey {
  if (!options?.allowOffline && typeof navigator !== "undefined" && navigator.onLine === false) {
    return "m62.action.offline";
  }
  if (error instanceof ApiRequestError) {
    if (error.status === 409) return "m62.action.conflict";
    if (error.status === 403) return "m62.action.forbidden";
    if (error.status === 404) return "m62.action.notFound";
    if (error.status === 422 || error.status === 400) return "m62.action.invalid";
  }
  return "m62.action.failed";
}

/** Maps an M62 PIA file upload error to a fixed message key (never echoes file metadata or server text, V-7). */
export function m62FileUploadErrorKey(error: unknown): MessageKey {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return "m62.action.offline";
  }
  if (error instanceof ApiRequestError) {
    if (error.status === 422) return "m61.file.checkFailed";
    if (error.status === 403) return "m62.action.forbidden";
    if (error.status === 404) return "m62.action.notFound";
    if (error.status === 409) return "m62.action.conflict";
    if (error.status === 400) return "m62.action.invalid";
  }
  if (error instanceof Error && error.message === "Connect to save") {
    return "m62.action.offline";
  }
  return "m61.file.uploadFailed";
}

/** Field paths reported by a 400 / 422 API error (paths only, never server messages). */
export function m62FieldPaths(error: unknown): ReadonlySet<string> {
  if (!(error instanceof ApiRequestError) || (error.status !== 422 && error.status !== 400)) {
    return new Set();
  }
  return new Set((error.error.details ?? []).map((detail) => detail.path));
}

/** Learner options (by `learner.id`) fetched only when the caller holds `m13.learner.read`. */
export function useM62LearnerOptions(): { value: string; label: string }[] {
  const t = useText();
  const learners = useLearners();
  const people = usePeople();
  return useMemo(() => {
    const byPerson = new Map<string, string>();
    for (const p of people.data?.items ?? []) byPerson.set(p.id, p.preferredName ?? p.legalName);
    return (learners.data?.items ?? []).map((l) => ({
      value: l.id,
      label: byPerson.get(l.personId) ?? t("m62.point.learnerLabel"),
    }));
  }, [learners.data, people.data, t]);
}
