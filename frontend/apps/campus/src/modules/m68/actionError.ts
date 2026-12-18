import { EmailSchema, type Internship, type InternshipKind } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { ApiRequestError, useLearners, useMe, usePeople } from "@nexus/services";
import { useMemo } from "react";
import { useM49StaffName } from "../m49/StaffPicker";

/** Whether the signed-in viewer holds `permission` (deny by default). */
export function useM68Permission(permission: string): boolean {
  const me = useMe();
  return me.data?.permissions.includes(permission) ?? false;
}

/**
 * Maps an M68 write error to a fixed message key.
 * Never echoes server text, learner names/ids, logbook text, comments, ratings or summaries (V-7).
 */
export function m68ErrorKey(
  error: unknown,
  options?: { readonly allowOffline?: boolean },
): MessageKey {
  if (!options?.allowOffline && typeof navigator !== "undefined" && navigator.onLine === false) {
    return "m68.action.offline";
  }
  if (error instanceof ApiRequestError) {
    if (error.status === 409) return "m68.action.conflict";
    if (error.status === 403) return "m68.action.forbidden";
    if (error.status === 404) return "m68.action.notFound";
    if (error.status === 422 || error.status === 400) return "m68.action.invalid";
  }
  return "m68.action.failed";
}

/** Extracts 422 field paths from an `ApiRequestError` without echoing server message text. */
export function serverFieldPaths(error: unknown): ReadonlySet<string> {
  if (!(error instanceof ApiRequestError) || error.status !== 422) return new Set();
  return new Set((error.error.details ?? []).map((detail) => detail.path));
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** True when `value` is a valid calendar date `YYYY-MM-DD`. */
export function isIsoDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/** True when `value` is a valid `YYYY-MM-DD` date that falls on a Monday (UTC). */
export function isMondayIsoDate(value: string): boolean {
  if (!isIsoDate(value)) return false;
  return new Date(`${value}T00:00:00Z`).getUTCDay() === 1;
}

export type InternshipFieldKey =
  | "learnerId"
  | "mentorStaffProfileId"
  | "hostName"
  | "role"
  | "supervisorName"
  | "supervisorEmail"
  | "startsOn"
  | "endsOn"
  | "requiredHours"
  | "credits"
  | "stipendMonthly"
  | "currency";

export const INTERNSHIP_FIELD_ERRORS: Readonly<Record<InternshipFieldKey, MessageKey>> = {
  learnerId: "m68.internship.error.learner",
  mentorStaffProfileId: "m68.internship.error.mentor",
  hostName: "m68.internship.error.hostName",
  role: "m68.internship.error.role",
  supervisorName: "m68.internship.error.supervisorName",
  supervisorEmail: "m68.internship.error.supervisorEmail",
  startsOn: "m68.internship.error.startsOn",
  endsOn: "m68.internship.error.endsOn",
  requiredHours: "m68.internship.error.requiredHours",
  credits: "m68.internship.error.credits",
  stipendMonthly: "m68.internship.error.stipend",
  currency: "m68.internship.error.currency",
};

export interface InternshipFormValues {
  learnerId: string;
  mentorId: string;
  kind: InternshipKind;
  hostName: string;
  role: string;
  supervisorName: string;
  supervisorEmail: string;
  startsOn: string;
  endsOn: string;
  requiredHours: string;
  credits: string;
  stipend: string;
  currency: string;
}

export function validateInternshipForm(v: InternshipFormValues, editing: boolean) {
  const next: Partial<Record<InternshipFieldKey, MessageKey>> = {};
  if (!editing && !v.learnerId) next.learnerId = INTERNSHIP_FIELD_ERRORS.learnerId;
  if (!v.mentorId) next.mentorStaffProfileId = INTERNSHIP_FIELD_ERRORS.mentorStaffProfileId;
  if (!v.hostName.trim() || v.hostName.trim().length > 120)
    next.hostName = INTERNSHIP_FIELD_ERRORS.hostName;
  if (!v.role.trim() || v.role.trim().length > 80) next.role = INTERNSHIP_FIELD_ERRORS.role;
  if (!v.supervisorName.trim() || v.supervisorName.trim().length > 120)
    next.supervisorName = INTERNSHIP_FIELD_ERRORS.supervisorName;
  if (!EmailSchema.safeParse(v.supervisorEmail.trim()).success)
    next.supervisorEmail = INTERNSHIP_FIELD_ERRORS.supervisorEmail;
  if (!isIsoDate(v.startsOn)) next.startsOn = INTERNSHIP_FIELD_ERRORS.startsOn;
  if (!isIsoDate(v.endsOn) || (isIsoDate(v.startsOn) && v.endsOn < v.startsOn))
    next.endsOn = INTERNSHIP_FIELD_ERRORS.endsOn;
  const hrs = Number(v.requiredHours);
  if (!Number.isInteger(hrs) || hrs < 1 || hrs > 4000)
    next.requiredHours = INTERNSHIP_FIELD_ERRORS.requiredHours;
  const credNum = v.credits.trim() === "" ? null : Number(v.credits.trim());
  if (
    credNum !== null &&
    (!Number.isFinite(credNum) || credNum < 0 || credNum > 60 || (credNum * 2) % 1 !== 0)
  )
    next.credits = INTERNSHIP_FIELD_ERRORS.credits;
  const stipTrim = v.stipend.trim();
  const currTrim = v.currency.trim().toUpperCase();
  let stipendMonthly: number | null = null;
  let currency: string | null = null;
  if (stipTrim !== "" || currTrim !== "") {
    const stipNum = Number(stipTrim);
    if (stipTrim === "" || !Number.isFinite(stipNum) || stipNum < 0)
      next.stipendMonthly = INTERNSHIP_FIELD_ERRORS.stipendMonthly;
    else stipendMonthly = Math.round(stipNum * 100);
    if (!/^[A-Z]{3}$/.test(currTrim)) next.currency = INTERNSHIP_FIELD_ERRORS.currency;
    else currency = currTrim;
  }
  return { next, hrs, credNum, stipendMonthly, currency };
}

export function useM68LearnerOptions() {
  const t = useText();
  const canRead = useM68Permission("m13.learner.read");
  const learners = useLearners();
  const people = usePeople();
  return useMemo(() => {
    const byPerson = new Map(
      (people.data?.items ?? []).map((p) => [p.id, p.preferredName ?? p.legalName]),
    );
    return (learners.data?.items ?? []).map((l) => ({
      value: l.id,
      label: (canRead ? byPerson.get(l.personId) : undefined) ?? t("m68.learner.fallback"),
    }));
  }, [canRead, learners.data, people.data, t]);
}

export function useM68MentorOptions(internships: readonly Internship[]) {
  const me = useMe();
  const staffName = useM49StaffName();
  return useMemo(() => {
    const ids = new Set<string>();
    for (const p of me.data?.roleProfiles ?? []) {
      if (p.kind === "staff" && p.status === "active") ids.add(p.id);
    }
    for (const row of internships) ids.add(row.mentorStaffProfileId);
    return [...ids].map((id, i) => ({ value: id, label: staffName(id, i) }));
  }, [me.data, internships, staffName]);
}
