import * as C from "@nexus/contracts";
import { expect, it } from "vitest";
import { CLASS_GROUPS, SUBJECT_OFFERINGS, SUBJECTS } from "./academics";
import * as A from "./appraisal";
import * as A2 from "./appraisal-2";
import { ACADEMIC_CALENDARS } from "./calendars";
import * as K from "./cover";
import { STAFF_EMPLOYMENTS } from "./hr";
import { TIMETABLE_SLOTS } from "./ops-timetable";
import { ROLE_PROFILES } from "./role-profiles";
import { STAFF_LEAVE_REQUESTS } from "./staff-attendance";
import { CREATED_AT, DEMO_TENANTS, INSTITUTIONS, UPDATED_AT } from "./tenants";

type Fixture = { id?: string; tenantId?: string };
type Parser = { safeParse(value: unknown): { error?: unknown } };

const appraisalSets: [string, Parser, readonly Fixture[]][] = [
  ["appraisal cycles", C.AppraisalCycleSchema, A.APPRAISAL_CYCLES],
  ["staff goals", C.StaffGoalSchema, A.STAFF_GOALS],
  ["staff observations", C.StaffObservationSchema, A.STAFF_OBSERVATIONS],
  ["appraisal reviews", C.AppraisalReviewSchema, A2.APPRAISAL_REVIEWS],
  ["PD courses", C.PdCourseSchema, A2.PD_COURSES],
  ["staff certifications", C.StaffCertificationSchema, A2.STAFF_CERTIFICATIONS],
  ["appraisal AI suggestions", C.AppraisalAiSuggestionSchema, A2.APPRAISAL_AI_SUGGESTIONS],
];

const coverSets: [string, Parser, readonly Fixture[]][] = [
  ["cover requests", C.CoverRequestSchema, K.COVER_REQUESTS],
  ["cover proposals", C.CoverProposalSchema, K.COVER_PROPOSALS],
  ["cover assignments", C.CoverAssignmentSchema, K.COVER_ASSIGNMENTS],
  ["cover fairness rules", C.CoverFairnessRuleSchema, K.COVER_FAIRNESS_RULES],
  ["cover loads", C.CoverLoadSchema, K.COVER_LOADS],
];

const allSets = [...appraisalSets, ...coverSets];
const allTenantIds = new Set<string>(DEMO_TENANTS.map(({ tenantId }) => tenantId));
const coverTenantIds = new Set<string>(
  INSTITUTIONS.filter(({ type }) => type === "k12" || type === "he").map(
    ({ tenantId }) => tenantId,
  ),
);
const nonCoverTenantIds = new Set<string>(
  INSTITUTIONS.filter(({ type }) => type === "ey" || type === "tp" || type === "sk").map(
    ({ tenantId }) => tenantId,
  ),
);
const staff = ROLE_PROFILES.filter(({ kind }) => kind === "staff");

function ref<T extends { id: string; tenantId: string }>(
  rows: readonly T[],
  id: string,
  tenantId: string,
): T {
  const row = rows.find((candidate) => candidate.id === id && candidate.tenantId === tenantId);
  if (!row) throw new Error(`Missing fixture reference ${id} in ${tenantId}`);
  return row;
}

function staffRef(id: string | null, tenantId: string) {
  if (id === null) return;
  ref(staff, id, tenantId);
  expect(
    STAFF_EMPLOYMENTS.some(
      (employment) => employment.staffProfileId === id && employment.tenantId === tenantId,
    ),
  ).toBe(true);
}

const unique = (keys: readonly string[]) => expect(new Set(keys).size).toBe(keys.length);
const expectAll = (actual: readonly string[], expected: readonly string[]) =>
  expect(new Set(actual)).toEqual(new Set(expected));

function scalars(value: unknown, key = ""): [string, string | number][] {
  if (typeof value === "string" || typeof value === "number") return [[key, value]];
  if (Array.isArray(value)) return value.flatMap((item) => scalars(item, key));
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([k, item]) => scalars(item, k));
  }
  return [];
}

function weekStartOf(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

function minutesBetween(startsAt: string, endsAt: string): number {
  const [sh = 0, sm = 0] = startsAt.split(":").map(Number);
  const [eh = 0, em = 0] = endsAt.split(":").map(Number);
  return eh * 60 + em - (sh * 60 + sm);
}

it.each(appraisalSets)(
  "%s parse, have unique ids and cover all 5 demo tenants",
  (name, schema, rows) => {
    expect(rows.length).toBeGreaterThan(0);
    unique(rows.flatMap(({ id }) => (id === undefined ? [] : [id])));
    for (const row of rows) expect(schema.safeParse(row).error, row.id ?? name).toBeUndefined();
    expect(new Set(rows.map(({ tenantId }) => tenantId))).toEqual(allTenantIds);
  },
);

it.each(coverSets)(
  "%s parse, have unique ids and belong only to K12 / HE tenants",
  (name, schema, rows) => {
    expect(rows.length).toBeGreaterThan(0);
    unique(rows.flatMap(({ id }) => (id === undefined ? [] : [id])));
    for (const row of rows) {
      expect(schema.safeParse(row).error, row.id ?? name).toBeUndefined();
      expect(nonCoverTenantIds.has(row.tenantId ?? "")).toBe(false);
    }
    expect(new Set(rows.map(({ tenantId }) => tenantId))).toEqual(coverTenantIds);
  },
);

it("covers every M50 and M51 status, mode, kind, decision, reason code and source", () => {
  expectAll(
    A.STAFF_GOALS.map((r) => r.status),
    C.StaffGoalStatusSchema.options,
  );
  expectAll(
    A.STAFF_OBSERVATIONS.map((r) => r.status),
    C.StaffObservationStatusSchema.options,
  );
  expectAll(
    A.APPRAISAL_CYCLES.map((r) => r.status),
    C.AppraisalCycleStatusSchema.options,
  );
  expectAll(
    A2.APPRAISAL_REVIEWS.map((r) => r.status),
    C.AppraisalReviewStatusSchema.options,
  );
  expectAll(
    A2.PD_COURSES.map((r) => r.mode),
    C.PdCourseModeSchema.options,
  );
  expectAll(
    A2.APPRAISAL_AI_SUGGESTIONS.map((r) => r.kind),
    C.AppraisalAiSuggestionKindSchema.options,
  );
  expectAll(
    A2.APPRAISAL_AI_SUGGESTIONS.map((r) => r.decision),
    C.AppraisalAiSuggestionDecisionSchema.options,
  );
  expectAll(
    K.COVER_REQUESTS.map((r) => r.status),
    C.CoverRequestStatusSchema.options,
  );
  expectAll(
    K.COVER_PROPOSALS.map((r) => r.decision),
    C.CoverProposalDecisionSchema.options,
  );
  expectAll(
    K.COVER_PROPOSALS.flatMap((r) => r.reasons.map((x) => x.code)),
    C.CoverProposalReasonCodeSchema.options,
  );
  expectAll(
    K.COVER_ASSIGNMENTS.map((r) => r.source),
    C.CoverAssignmentSourceSchema.options,
  );
  expectAll(
    K.COVER_ASSIGNMENTS.map((r) => r.status),
    C.CoverAssignmentStatusSchema.options,
  );
});

it("links M50 goals, observations, cycles, reviews, PD, certifications and AI suggestions", () => {
  for (const cycle of A.APPRAISAL_CYCLES) ref(INSTITUTIONS, cycle.institutionId, cycle.tenantId);

  for (const goal of A.STAFF_GOALS) {
    ref(STAFF_EMPLOYMENTS, goal.staffEmploymentId, goal.tenantId);
    if (goal.appraisalCycleId) {
      const cycle = ref(A.APPRAISAL_CYCLES, goal.appraisalCycleId, goal.tenantId);
      if (goal.dueOn) expect(goal.dueOn >= cycle.startsOn && goal.dueOn <= cycle.endsOn).toBe(true);
    }
  }

  for (const obs of A.STAFF_OBSERVATIONS) {
    staffRef(obs.observedStaffProfileId, obs.tenantId);
    staffRef(obs.observerStaffProfileId, obs.tenantId);
    expect(obs.observerStaffProfileId).not.toBe(obs.observedStaffProfileId);
    if (obs.classGroupId) ref(CLASS_GROUPS, obs.classGroupId, obs.tenantId);
  }

  for (const review of A2.APPRAISAL_REVIEWS) {
    const cycle = ref(A.APPRAISAL_CYCLES, review.appraisalCycleId, review.tenantId);
    const emp = ref(STAFF_EMPLOYMENTS, review.staffEmploymentId, review.tenantId);
    staffRef(review.reviewerStaffProfileId, review.tenantId);
    expect(review.reviewerStaffProfileId).not.toBe(emp.staffProfileId);
    for (const stamp of [review.completedAt, review.signedOffAt]) {
      if (!stamp) continue;
      const day = stamp.slice(0, 10);
      expect(day >= cycle.startsOn && day <= cycle.endsOn).toBe(true);
    }
  }

  for (const course of A2.PD_COURSES) expect(course.provider).toBe("demo");

  const certFiles: string[] = [];
  expect(
    A2.STAFF_CERTIFICATIONS.some((c) => c.expiresOn !== null && c.expiresOn < "2026-09-15"),
  ).toBe(true);
  expect(A2.STAFF_CERTIFICATIONS.some((c) => c.expiresOn === null)).toBe(true);
  for (const cert of A2.STAFF_CERTIFICATIONS) {
    staffRef(cert.staffProfileId, cert.tenantId);
    if (cert.pdCourseId) ref(A2.PD_COURSES, cert.pdCourseId, cert.tenantId);
    if (cert.certificateFileId) {
      expect(cert.certificateFileId).not.toMatch(/[/\\:]/);
      certFiles.push(cert.certificateFileId);
    }
  }
  unique(certFiles);

  for (const ai of A2.APPRAISAL_AI_SUGGESTIONS) {
    if (ai.observationId) ref(A.STAFF_OBSERVATIONS, ai.observationId, ai.tenantId);
    if (ai.appraisalReviewId) ref(A2.APPRAISAL_REVIEWS, ai.appraisalReviewId, ai.tenantId);
    for (const courseId of ai.suggestedPdCourseIds) ref(A2.PD_COURSES, courseId, ai.tenantId);
    staffRef(ai.decidedByStaffProfileId, ai.tenantId);
    expect(ai.text).not.toMatch(/\d/);
  }
});

it("links M51 requests, proposals, assignments, rules and reconciles weekly cover loads", () => {
  expect(K.COVER_REQUESTS.some((r) => r.staffLeaveRequestId !== null)).toBe(true);
  expect(K.COVER_REQUESTS.some((r) => r.staffLeaveRequestId === null)).toBe(true);

  for (const req of K.COVER_REQUESTS) {
    ref(INSTITUTIONS, req.institutionId, req.tenantId);
    staffRef(req.absentStaffProfileId, req.tenantId);
    if (req.staffLeaveRequestId) {
      const leave = ref(STAFF_LEAVE_REQUESTS, req.staffLeaveRequestId, req.tenantId);
      expect(leave.staffProfileId).toBe(req.absentStaffProfileId);
      expect(req.date >= leave.from && req.date <= leave.to).toBe(true);
    }
    for (const period of req.periods) {
      const slot = ref(TIMETABLE_SLOTS, period.timetableSlotId, req.tenantId);
      const offering = ref(SUBJECT_OFFERINGS, slot.subjectOfferingId, req.tenantId);
      ref(CLASS_GROUPS, period.classGroupId, req.tenantId);
      expect(period.classGroupId).toBe(offering.classGroupId);
      if (period.subjectId) {
        ref(SUBJECTS, period.subjectId, req.tenantId);
        expect(period.subjectId).toBe(offering.subjectId);
      }
      expect(period.startsAt).toBe(slot.start);
      expect(period.endsAt).toBe(slot.end);
    }
  }

  for (const prop of K.COVER_PROPOSALS) {
    const req = ref(K.COVER_REQUESTS, prop.coverRequestId, prop.tenantId);
    staffRef(prop.proposedStaffProfileId, prop.tenantId);
    staffRef(prop.chosenStaffProfileId, prop.tenantId);
    staffRef(prop.decidedByStaffProfileId, prop.tenantId);
    expect(prop.proposedStaffProfileId).not.toBe(req.absentStaffProfileId);
    expect(prop.chosenStaffProfileId).not.toBe(req.absentStaffProfileId);
    expect(req.periods.some((p) => p.timetableSlotId === prop.timetableSlotId)).toBe(true);
  }

  const expectedLoads = new Map<string, { covers: number; minutes: number }>();
  for (const asg of K.COVER_ASSIGNMENTS) {
    const req = ref(K.COVER_REQUESTS, asg.coverRequestId, asg.tenantId);
    staffRef(asg.coverStaffProfileId, asg.tenantId);
    staffRef(asg.assignedByStaffProfileId, asg.tenantId);
    expect(asg.coverStaffProfileId).not.toBe(req.absentStaffProfileId);
    const period = req.periods.find((p) => p.timetableSlotId === asg.timetableSlotId);
    if (!period) throw new Error(`Assignment slot ${asg.timetableSlotId} not in ${req.id}`);
    if (asg.coverProposalId) {
      const prop = ref(K.COVER_PROPOSALS, asg.coverProposalId, asg.tenantId);
      expect(prop.coverRequestId).toBe(asg.coverRequestId);
      expect(prop.timetableSlotId).toBe(asg.timetableSlotId);
      expect(asg.coverStaffProfileId).toBe(
        prop.chosenStaffProfileId ?? prop.proposedStaffProfileId,
      );
    }
    if (asg.status === "done" || asg.status === "assigned") {
      const key = `${asg.tenantId}:${asg.coverStaffProfileId}:${weekStartOf(req.date)}`;
      const cur = expectedLoads.get(key) ?? { covers: 0, minutes: 0 };
      cur.covers += 1;
      cur.minutes += minutesBetween(period.startsAt, period.endsAt);
      expectedLoads.set(key, cur);
    }
  }

  expect(K.COVER_FAIRNESS_RULES).toHaveLength(coverTenantIds.size);
  unique(K.COVER_FAIRNESS_RULES.map(({ tenantId }) => tenantId));
  for (const rule of K.COVER_FAIRNESS_RULES) {
    ref(INSTITUTIONS, rule.institutionId, rule.tenantId);
    for (const id of rule.excludeStaffProfileIds) staffRef(id, rule.tenantId);
  }

  unique(K.COVER_LOADS.map((l) => `${l.tenantId}:${l.staffProfileId}:${l.weekStart}`));
  expect(K.COVER_LOADS).toHaveLength(expectedLoads.size);
  for (const load of K.COVER_LOADS) {
    staffRef(load.staffProfileId, load.tenantId);
    const key = `${load.tenantId}:${load.staffProfileId}:${load.weekStart}`;
    expect({ covers: load.covers, minutes: load.minutes }).toEqual(expectedLoads.get(key));
  }
});

it("keeps business dates inside each tenant's calendar and holds no URLs or emails", () => {
  for (const [, , rows] of allSets) {
    for (const row of rows) {
      if (!row.tenantId) continue;
      const calendar = ACADEMIC_CALENDARS.find(({ tenantId }) => tenantId === row.tenantId);
      if (!calendar) throw new Error(`Missing calendar for ${row.tenantId}`);
      for (const [, value] of scalars(row)) {
        if (typeof value !== "string") continue;
        expect(value).not.toMatch(/(?:[a-z][a-z\d+.-]*:\/\/|www\.)/i);
        expect(value).not.toMatch(/\S+@\S+\.\S+/);
        if (
          !/^\d{4}-\d{2}-\d{2}(T|$)/.test(value) ||
          value === CREATED_AT ||
          value === UPDATED_AT
        ) {
          continue;
        }
        const day = value.slice(0, 10);
        expect(day >= calendar.startsOn && day <= calendar.endsOn, `${row.tenantId}: ${day}`).toBe(
          true,
        );
      }
    }
  }
});
