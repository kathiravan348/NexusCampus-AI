import * as C from "@nexus/contracts";
import { expect, it } from "vitest";
import { ACADEMIC_CALENDARS } from "./calendars";
import * as H from "./hr";
import { TENANT } from "./ids";
import * as R from "./recruitment";
import * as R2 from "./recruitment-2";
import { ROLE_PROFILES } from "./role-profiles";
import { CAMPUSES, DEMO_TENANTS, INSTITUTIONS } from "./tenants";

type TenantRow = { tenantId: string; id: string };
type Parser = { safeParse(value: unknown): { error?: unknown } };

const sets: [string, Parser, readonly TenantRow[]][] = [
  ["positions", C.PositionSchema, H.POSITIONS],
  ["staff employments", C.StaffEmploymentSchema, H.STAFF_EMPLOYMENTS],
  ["onboarding tasks", C.OnboardingTaskSchema, H.ONBOARDING_TASKS],
  ["job posts", C.JobPostSchema, R.JOB_POSTS],
  ["applicants", C.ApplicantSchema, R.APPLICANTS],
  ["cv screening suggestions", C.CvScreeningSuggestionSchema, R2.CV_SCREENING_SUGGESTIONS],
  ["interviews", C.InterviewSchema, R2.INTERVIEWS],
  ["offers", C.OfferSchema, R2.OFFERS],
];

const staff = ROLE_PROFILES.filter((row) => row.kind === "staff");
const recruitingTenants = [TENANT.riverside, TENANT.northbridge];

function ref<T extends TenantRow>(rows: readonly T[], id: string | null, tenantId: string): T {
  const row = rows.find((candidate) => candidate.id === id && candidate.tenantId === tenantId);
  if (!row) throw new Error(`Missing fixture reference ${id} in ${tenantId}`);
  return row;
}

function unique(keys: readonly string[]) {
  expect(new Set(keys).size).toBe(keys.length);
}

function covers<T, K extends keyof T>(rows: readonly T[], key: K, expected: readonly T[K][]) {
  expect(new Set(rows.map((row) => row[key]))).toEqual(new Set(expected));
}

function expectInCalendarYear(tenantId: string, value: string | null) {
  if (!value) return;
  const date = value.slice(0, 10);
  const cal = ACADEMIC_CALENDARS.find((c) => c.tenantId === tenantId);
  if (!cal) throw new Error(`Missing calendar for ${tenantId}`);
  expect(date >= cal.startsOn && date <= cal.endsOn, `${tenantId}: ${date}`).toBe(true);
}

function collectStrings(value: unknown, key = ""): [string, string][] {
  if (typeof value === "string") return [[key, value]];
  if (Array.isArray(value)) return value.flatMap((item) => collectStrings(item, key));
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([k, v]) => collectStrings(v, k));
  }
  return [];
}

it.each(sets)("%s parse and have unique IDs", (name, schema, rows) => {
  expect(rows.length).toBeGreaterThan(0);
  unique(rows.map((row) => row.id));
  for (const row of rows) {
    expect(DEMO_TENANTS.some((tenant) => tenant.tenantId === row.tenantId)).toBe(true);
    expect(schema.safeParse(row).error, row.id || name).toBeUndefined();
  }
});

it("covers every M47 status, stage, band, decision, mode and task kind", () => {
  covers(H.POSITIONS, "status", C.PositionStatusSchema.options);
  covers(H.STAFF_EMPLOYMENTS, "status", C.EmploymentStatusSchema.options);
  covers(H.ONBOARDING_TASKS, "kind", C.OnboardingTaskKindSchema.options);
  covers(R.JOB_POSTS, "status", C.JobPostStatusSchema.options);
  covers(R.APPLICANTS, "stage", C.ApplicantStageSchema.options);
  covers(R2.CV_SCREENING_SUGGESTIONS, "matchBand", C.CvMatchBandSchema.options);
  covers(R2.CV_SCREENING_SUGGESTIONS, "decision", C.CvScreeningDecisionSchema.options);
  covers(R2.INTERVIEWS, "mode", C.InterviewModeSchema.options);
  covers(R2.INTERVIEWS, "status", C.InterviewStatusSchema.options);
  covers(R2.OFFERS, "status", C.OfferStatusSchema.options);

  for (const { tenantId } of DEMO_TENANTS) {
    const hasOpen = H.POSITIONS.some(
      (p) => p.tenantId === tenantId && p.status === "open" && p.filledCount < p.headcount,
    );
    expect(hasOpen, tenantId).toBe(true);
  }
  const hasLeft = H.STAFF_EMPLOYMENTS.some((e) => e.status === "left" && e.leftReason !== null);
  const hasDone = H.ONBOARDING_TASKS.some((t) => t.doneAt !== null && t.doneByStaffProfileId);
  const hasOpenTask = H.ONBOARDING_TASKS.some(
    (t) => t.doneAt === null && t.doneByStaffProfileId === null,
  );
  const hasRejected = R.APPLICANTS.some((a) => a.stage === "rejected" && a.rejectionReason);
  const hasOverridden = R2.CV_SCREENING_SUGGESTIONS.some(
    (s) => s.decision === "overridden" && s.decidedByStaffProfileId !== null && s.decidedAt,
  );
  expect(hasLeft).toBe(true);
  expect(hasDone).toBe(true);
  expect(hasOpenTask).toBe(true);
  expect(hasRejected).toBe(true);
  expect(hasOverridden).toBe(true);
});

it("links HR positions, staff employments and onboarding tasks within each tenant", () => {
  unique(H.POSITIONS.map((p) => `${p.institutionId}:${p.code}`));
  for (const pos of H.POSITIONS) {
    ref(INSTITUTIONS, pos.institutionId, pos.tenantId);
    if (pos.campusId) {
      expect(ref(CAMPUSES, pos.campusId, pos.tenantId).institutionId).toBe(pos.institutionId);
    }
    const active = H.STAFF_EMPLOYMENTS.filter(
      (e) => e.tenantId === pos.tenantId && e.positionId === pos.id && e.status === "active",
    );
    expect(pos.filledCount, pos.id).toBe(active.length);
  }

  expect(H.STAFF_EMPLOYMENTS).toHaveLength(staff.length);
  unique(H.STAFF_EMPLOYMENTS.map((e) => e.staffProfileId));
  unique(H.STAFF_EMPLOYMENTS.map((e) => `${e.tenantId}:${e.employeeNumber}`));
  for (const emp of H.STAFF_EMPLOYMENTS) {
    ref(staff, emp.staffProfileId, emp.tenantId);
    if (emp.positionId) ref(H.POSITIONS, emp.positionId, emp.tenantId);
    if (emp.lineManagerStaffProfileId) {
      const mgr = H.STAFF_EMPLOYMENTS.find(
        (c) => c.tenantId === emp.tenantId && c.staffProfileId === emp.lineManagerStaffProfileId,
      );
      expect(mgr?.status, emp.id).toBe("active");
    }
    for (const last4 of [emp.bankAccountLast4, emp.taxIdLast4]) {
      if (last4 !== null) expect(last4).toMatch(/^\d{4}$/);
    }
    expectInCalendarYear(emp.tenantId, emp.startDate);
    expectInCalendarYear(emp.tenantId, emp.endDate);
    expectInCalendarYear(emp.tenantId, emp.probationEndsOn);
  }

  for (const { tenantId } of DEMO_TENANTS) {
    const rows = H.STAFF_EMPLOYMENTS.filter((e) => e.tenantId === tenantId);
    const heads = rows.filter((e) => e.lineManagerStaffProfileId === null);
    expect(heads, tenantId).toHaveLength(1);
    const managers = new Set(rows.map((e) => e.lineManagerStaffProfileId).filter(Boolean));
    expect(managers, tenantId).toEqual(new Set([heads[0]?.staffProfileId]));
  }

  for (const task of H.ONBOARDING_TASKS) {
    const emp = ref(H.STAFF_EMPLOYMENTS, task.staffEmploymentId, task.tenantId);
    expect(emp.status).toBe("onboarding");
    if (task.ownerStaffProfileId) ref(staff, task.ownerStaffProfileId, task.tenantId);
    if (task.doneByStaffProfileId) ref(staff, task.doneByStaffProfileId, task.tenantId);
    expectInCalendarYear(task.tenantId, task.dueOn);
    expectInCalendarYear(task.tenantId, task.doneAt);
  }
});

it("links recruitment posts, applicants, screening, interviews and offers", () => {
  covers(R.JOB_POSTS, "tenantId", recruitingTenants);
  for (const post of R.JOB_POSTS) {
    ref(H.POSITIONS, post.positionId, post.tenantId);
    for (const ch of post.channels) expect(ch.providerKey).toBe("demo");
    expectInCalendarYear(post.tenantId, post.closesOn);
    expectInCalendarYear(post.tenantId, post.publishedAt);
  }

  for (const applicant of R.APPLICANTS) {
    expect(recruitingTenants).toContain(applicant.tenantId);
    ref(R.JOB_POSTS, applicant.jobPostId, applicant.tenantId);
    expect(applicant.email).toMatch(/^[^@\s]+@[a-z0-9.-]+\.example\.edu$/i);
    if (applicant.phone !== null) expect(applicant.phone).toMatch(/^\+9190000001\d{2}$/);
    expectInCalendarYear(applicant.tenantId, applicant.retainUntil);
  }

  const traits = [
    "age",
    "gender",
    "female",
    "male",
    "woman",
    "man",
    "photo",
    "religion",
    "caste",
    "disability",
    "disabled",
    "marital",
    "married",
    "pregnant",
    "race",
    "ethnicity",
  ];
  const protectedTrait = new RegExp(`\\b(${traits.join("|")})\\b`, "i");
  for (const s of R2.CV_SCREENING_SUGGESTIONS) {
    const applicant = ref(R.APPLICANTS, s.applicantId, s.tenantId);
    expect(applicant.cv, s.id).not.toBeNull();
    if (s.decidedByStaffProfileId) ref(staff, s.decidedByStaffProfileId, s.tenantId);
    expectInCalendarYear(s.tenantId, s.decidedAt);
    for (const r of s.reasons) {
      expect(`${r.criterion} ${r.evidence}`).not.toMatch(protectedTrait);
    }
  }

  for (const iv of R2.INTERVIEWS) {
    ref(R.APPLICANTS, iv.applicantId, iv.tenantId);
    for (const pid of iv.panelStaffProfileIds) ref(staff, pid, iv.tenantId);
    for (const sc of iv.scores) ref(staff, sc.staffProfileId, iv.tenantId);
    expect(iv.scores.length > 0, iv.id).toBe(iv.status === "done");
    expectInCalendarYear(iv.tenantId, iv.scheduledAt);
  }

  for (const offer of R2.OFFERS) {
    const applicant = ref(R.APPLICANTS, offer.applicantId, offer.tenantId);
    const post = ref(R.JOB_POSTS, applicant.jobPostId, offer.tenantId);
    ref(H.POSITIONS, offer.positionId, offer.tenantId);
    expect(offer.positionId).toBe(post.positionId);
    const inst = INSTITUTIONS.find((i) => i.tenantId === offer.tenantId);
    expect(offer.currency).toBe(inst?.locale.currency);
    expect(Number.isInteger(offer.annualSalary) && offer.annualSalary > 0).toBe(true);
    expectInCalendarYear(offer.tenantId, offer.startDate);
    expectInCalendarYear(offer.tenantId, offer.sentAt);
    expectInCalendarYear(offer.tenantId, offer.respondedAt);
  }
});

it("contains no URLs, full bank/tax numbers or emails outside example.edu", () => {
  const allowedLongDigits = new Set(["phone", "sha256"]);
  for (const [, , rows] of sets) {
    for (const [key, value] of collectStrings(rows)) {
      expect(value, `${key}: ${value}`).not.toMatch(/https?:\/\/|www\./i);
      if (value.includes("@")) {
        expect(value, `${key}: ${value}`).toMatch(/^[^@\s]+@[a-z0-9.-]+\.example\.edu$/i);
      }
      if (!allowedLongDigits.has(key)) {
        expect(value, `${key}: ${value}`).not.toMatch(/\d{5,}/);
      }
    }
  }
});
