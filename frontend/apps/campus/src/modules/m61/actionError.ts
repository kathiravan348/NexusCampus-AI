import {
  AllergyInputSchema,
  AllergyUpdateInputSchema,
  ClinicVisitCloseInputSchema,
  ClinicVisitOpenInputSchema,
  HealthIncidentInputSchema,
  ImmunisationInputSchema,
  type AllergenTag,
  type AllergyInput,
  type AllergySeverity,
  type AllergyUpdateInput,
  type ClinicOutcome,
  type ClinicVisit,
  type ClinicVisitCloseInput,
  type ClinicVisitOpenInput,
  type HealthIncidentInput,
  type ImmunisationInput,
  type ImmunisationSource,
  type InjuryLevel,
  type PatientKind,
} from "@nexus/contracts";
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

/** Field paths reported by a 400 / 422 API error (paths only, never server messages). */
export function m61FieldPaths(error: unknown): ReadonlySet<string> {
  if (!(error instanceof ApiRequestError) || (error.status !== 422 && error.status !== 400)) {
    return new Set();
  }
  return new Set((error.error.details ?? []).map((detail) => detail.path));
}

/** Current local wall-clock value for `<input type="datetime-local">` (`YYYY-MM-DDTHH:mm`). */
export function localInputNow(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

/** Calendar date `YYYY-MM-DD` in the tenant's time zone. */
export function localDateInZone(timeZone: string, date: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/** Parses a `datetime-local` or ISO string into a UTC ISO-8601 instant (`Z`), or `null` if invalid. */
export function localInputToUtcIso(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const ms = Date.parse(trimmed);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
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

export type ValidationResult<T, F extends string> =
  | { readonly ok: true; readonly data: T }
  | {
      readonly ok: false;
      readonly fields: Partial<Record<F, MessageKey>>;
      readonly form?: MessageKey;
    };

export function validateOpenVisit(v: {
  campusId: string;
  patientKind: PatientKind;
  patientRefId: string;
  arrivedAt: string;
  complaint: string;
}): ValidationResult<
  ClinicVisitOpenInput,
  "campusId" | "patientRefId" | "arrivedAt" | "complaint"
> {
  const fields: Partial<
    Record<"campusId" | "patientRefId" | "arrivedAt" | "complaint", MessageKey>
  > = {};
  if (!v.campusId) fields.campusId = "m61.visit.campusRequired";
  if (!v.patientRefId) fields.patientRefId = "m61.visit.patientRequired";
  const arrivedIso = localInputToUtcIso(v.arrivedAt);
  if (!arrivedIso || Date.parse(arrivedIso) > Date.now() + 5 * 60_000) {
    fields.arrivedAt = "m61.visit.arrivedAtInvalid";
  }
  if (!v.complaint.trim()) fields.complaint = "m61.visit.complaintRequired";
  if (Object.keys(fields).length > 0) return { ok: false, fields };
  const parsed = ClinicVisitOpenInputSchema.safeParse({
    campusId: v.campusId,
    patientKind: v.patientKind,
    patientRefId: v.patientRefId,
    arrivedAt: arrivedIso,
    complaint: v.complaint.trim(),
    clientId: globalThis.crypto.randomUUID(),
    deviceId: null,
  });
  return parsed.success
    ? { ok: true, data: parsed.data }
    : { ok: false, fields: {}, form: "m61.action.invalid" };
}

export function validateCloseVisit(
  visit: ClinicVisit,
  v: { leftAt: string; outcome: ClinicOutcome; assessment: string; guardianNotifiedAt: string },
): ValidationResult<ClinicVisitCloseInput, "leftAt" | "guardianNotifiedAt"> {
  const fields: Partial<Record<"leftAt" | "guardianNotifiedAt", MessageKey>> = {};
  const leftIso = localInputToUtcIso(v.leftAt);
  if (!leftIso || Date.parse(leftIso) < Date.parse(visit.arrivedAt)) {
    fields.leftAt = "m61.visit.leftAtInvalid";
  }
  const needsNotice =
    visit.patientKind === "learner" && (v.outcome === "sent_home" || v.outcome === "hospital");
  const notifiedIso = v.guardianNotifiedAt.trim() ? localInputToUtcIso(v.guardianNotifiedAt) : null;
  if ((needsNotice && !notifiedIso) || (v.guardianNotifiedAt.trim() && !notifiedIso)) {
    fields.guardianNotifiedAt = "m61.visit.guardianNoticeRequired";
  }
  if (Object.keys(fields).length > 0) return { ok: false, fields };
  const parsed = ClinicVisitCloseInputSchema.safeParse({
    leftAt: leftIso,
    outcome: v.outcome,
    assessment: v.assessment.trim() || null,
    guardianNotifiedAt: notifiedIso,
  });
  return parsed.success
    ? { ok: true, data: parsed.data }
    : { ok: false, fields: {}, form: "m61.action.invalid" };
}

export function validateAllergy(
  isEdit: boolean,
  v: {
    learnerId: string;
    allergen: string;
    severity: AllergySeverity;
    tags: readonly AllergenTag[];
    reaction: string;
  },
): ValidationResult<AllergyInput | AllergyUpdateInput, "learnerId" | "allergen"> {
  const fields: Partial<Record<"learnerId" | "allergen", MessageKey>> = {};
  if (!isEdit && !v.learnerId) fields.learnerId = "m61.allergy.learnerRequired";
  if (!v.allergen.trim()) fields.allergen = "m61.allergy.allergenRequired";
  if (Object.keys(fields).length > 0) return { ok: false, fields };
  const base = {
    allergen: v.allergen.trim(),
    allergenTags: [...v.tags],
    severity: v.severity,
    reaction: v.reaction.trim() || null,
    emergencyPlanFileId: null,
  };
  const parsed = isEdit
    ? AllergyUpdateInputSchema.safeParse(base)
    : AllergyInputSchema.safeParse({ ...base, learnerId: v.learnerId });
  return parsed.success
    ? { ok: true, data: parsed.data }
    : { ok: false, fields: {}, form: "m61.action.invalid" };
}

export function validateImmunisation(
  today: string,
  v: {
    learnerId: string;
    vaccine: string;
    doseNumber: string;
    givenOn: string;
    source: ImmunisationSource;
  },
): ValidationResult<ImmunisationInput, "learnerId" | "vaccine" | "doseNumber" | "givenOn"> {
  const dose = Number(v.doseNumber);
  const fields: Partial<Record<"learnerId" | "vaccine" | "doseNumber" | "givenOn", MessageKey>> =
    {};
  if (!v.learnerId) fields.learnerId = "m61.allergy.learnerRequired";
  if (!v.vaccine.trim()) fields.vaccine = "m61.immunisation.vaccineRequired";
  if (!Number.isInteger(dose) || dose < 1 || dose > 10) {
    fields.doseNumber = "m61.immunisation.doseNumberInvalid";
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.givenOn) || v.givenOn > today) {
    fields.givenOn = "m61.immunisation.givenOnInvalid";
  }
  if (Object.keys(fields).length > 0) return { ok: false, fields };
  const parsed = ImmunisationInputSchema.safeParse({
    learnerId: v.learnerId,
    vaccine: v.vaccine.trim(),
    doseNumber: dose,
    givenOn: v.givenOn,
    source: v.source,
    evidenceFileId: null,
  });
  return parsed.success
    ? { ok: true, data: parsed.data }
    : { ok: false, fields: {}, form: "m61.action.invalid" };
}

export function validateIncident(v: {
  campusId: string;
  learnerId: string;
  occurredAt: string;
  place: string;
  injury: InjuryLevel;
  guardianNotifiedAt: string;
  clinicVisitId: string;
  description: string;
}): ValidationResult<
  HealthIncidentInput,
  "campusId" | "learnerId" | "occurredAt" | "place" | "description" | "guardianNotifiedAt"
> {
  const fields: Partial<
    Record<
      "campusId" | "learnerId" | "occurredAt" | "place" | "description" | "guardianNotifiedAt",
      MessageKey
    >
  > = {};
  if (!v.campusId) fields.campusId = "m61.visit.campusRequired";
  if (!v.learnerId) fields.learnerId = "m61.allergy.learnerRequired";
  const occurredIso = localInputToUtcIso(v.occurredAt);
  if (!occurredIso) fields.occurredAt = "m61.incident.occurredAtInvalid";
  if (!v.place.trim()) fields.place = "m61.incident.placeRequired";
  if (!v.description.trim()) fields.description = "m61.incident.descriptionRequired";
  const notifiedIso = v.guardianNotifiedAt.trim() ? localInputToUtcIso(v.guardianNotifiedAt) : null;
  if ((v.injury !== "none" && !notifiedIso) || (v.guardianNotifiedAt.trim() && !notifiedIso)) {
    fields.guardianNotifiedAt = "m61.visit.guardianNoticeRequired";
  }
  if (Object.keys(fields).length > 0) return { ok: false, fields };
  const parsed = HealthIncidentInputSchema.safeParse({
    campusId: v.campusId,
    learnerId: v.learnerId,
    occurredAt: occurredIso,
    place: v.place.trim(),
    description: v.description.trim(),
    injury: v.injury,
    emergencyEventId: null,
    clinicVisitId: v.clinicVisitId || null,
    guardianNotifiedAt: notifiedIso,
  });
  return parsed.success
    ? { ok: true, data: parsed.data }
    : { ok: false, fields: {}, form: "m61.action.invalid" };
}
