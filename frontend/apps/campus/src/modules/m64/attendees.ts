import type { AttendeeKind, Learner } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useMe, useNamesOfLearners } from "@nexus/services";
import { useMemo } from "react";
import { useFirstLearners } from "../../app/PersonField";
import { useOwnStaffProfileId } from "./actionError";

export interface AttendeeOption {
  readonly value: string;
  readonly kind: AttendeeKind;
  readonly refId: string | null;
  readonly label: string;
}

export const FIND_LEARNER = "find";

/** Among many learners one is found with a field of its own, so the list then says only "learner". */
export function useAttendeeOptions(
  canManage: boolean,
  found: Learner | null,
): readonly AttendeeOption[] {
  const t = useText();
  const me = useMe().data;
  const ownStaffId = useOwnStaffProfileId();
  const { rows: learners, many } = useFirstLearners();
  const { names } = useNamesOfLearners(many ? [] : learners.map((row) => row.id));
  return useMemo<readonly AttendeeOption[]>(() => {
    const out: AttendeeOption[] = [];
    const seen = new Set<string>();
    const add = (value: string, kind: AttendeeKind, refId: string | null, label: string) => {
      if (seen.has(value)) return;
      seen.add(value);
      out.push({ value, kind, refId, label });
    };
    const fallback = t("m64.registration.attendeeKind.learner");
    if (many) add(FIND_LEARNER, "learner", found?.roleProfileId ?? null, fallback);
    else
      for (const { id, roleProfileId } of learners)
        add(`learner:${roleProfileId}`, "learner", roleProfileId, names.get(id) ?? fallback);
    const roles = me?.roleProfiles ?? [];
    const selfL = roles.find((r) => r.kind === "learner" && r.status === "active");
    if (selfL) {
      const name = me?.person.preferredName ?? me?.person.legalName ?? t("m64.registration.you");
      add(`learner:${selfL.id}`, "learner", selfL.id, name);
    }
    if (ownStaffId)
      add(`staff:${ownStaffId}`, "staff", ownStaffId, t("m64.registration.form.selfStaff"));
    const isGuard = roles.some((r) => r.kind === "guardian" && r.status === "active");
    if (isGuard && me?.person.id) {
      const label = t("m64.registration.form.selfGuardian");
      add(`guardian:${me.person.id}`, "guardian", me.person.id, label);
    }
    if (canManage) add("guest", "guest", null, t("m64.registration.form.guestOption"));
    return out;
  }, [learners, many, found, names, me, ownStaffId, canManage, t]);
}
