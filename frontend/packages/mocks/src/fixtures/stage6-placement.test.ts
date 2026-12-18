import {
  GuidanceSessionSchema,
  JobMatchBandSchema,
  JobMatchDecisionSchema,
  JobMatchSchema,
  PlacementApplicationSchema,
  PlacementApplicationStatusSchema,
  PlacementDriveModeSchema,
  PlacementDriveSchema,
  PlacementDriveStatusSchema,
  PlacementOfferSchema,
  PlacementOfferStatusSchema,
  RecruiterSchema,
  ResumeReviewSchema,
} from "@nexus/contracts";
import { describe, expect, it } from "vitest";
import { PERSON, TENANT } from "./ids";
import { LEARNER, PROGRAM } from "./ids-stage3";
import * as IDS from "./ids-stage6-placement";
import {
  PLACEMENT_APPLICATIONS,
  PLACEMENT_DRIVES,
  PLACEMENT_OFFERS,
  RECRUITERS,
} from "./placement";
import { GUIDANCE_SESSIONS, JOB_MATCHES, RESUME_REVIEWS } from "./placement-2";
import { ROLE_PROFILES } from "./role-profiles";
import { INSTITUTIONS } from "./tenants";

const fixtureSets = [
  [RecruiterSchema, RECRUITERS, IDS.RECRUITER],
  [PlacementDriveSchema, PLACEMENT_DRIVES, IDS.PLACEMENT_DRIVE],
  [PlacementApplicationSchema, PLACEMENT_APPLICATIONS, IDS.PLACEMENT_APPLICATION],
  [PlacementOfferSchema, PLACEMENT_OFFERS, IDS.PLACEMENT_OFFER],
  [GuidanceSessionSchema, GUIDANCE_SESSIONS, IDS.GUIDANCE_SESSION],
  [ResumeReviewSchema, RESUME_REVIEWS, IDS.RESUME_REVIEW],
  [JobMatchSchema, JOB_MATCHES, IDS.JOB_MATCH],
] as const;

const tenants = new Set<string>([TENANT.riverside, TENANT.northbridge]);
const recruiters = new Map(RECRUITERS.map((row) => [row.id, row]));
const drives = new Map(PLACEMENT_DRIVES.map((row) => [row.id, row]));
const applications = new Map(PLACEMENT_APPLICATIONS.map((row) => [row.id, row]));
const profiles = new Map(ROLE_PROFILES.map((row) => [row.id, row]));
const learnerPeople = new Map<string, string>(
  (Object.keys(LEARNER) as (keyof typeof LEARNER)[]).map((key) => [LEARNER[key], PERSON[key]]),
);

function expectStaff(id: string, tenantId: string) {
  expect(profiles.get(id)).toMatchObject({ tenantId, kind: "staff" });
}

function expectLearner(id: string, tenantId: string) {
  expect(
    ROLE_PROFILES.some(
      (row) =>
        row.personId === learnerPeople.get(id) &&
        row.tenantId === tenantId &&
        row.kind === "learner",
    ),
  ).toBe(true);
}

function expectCurrency(currency: string, tenantId: string) {
  expect(currency).toBe(INSTITUTIONS.find((row) => row.tenantId === tenantId)?.locale.currency);
}

describe("Stage 6 M67 fixtures (NEX-548)", () => {
  it("parses all rows and uses unique stable IDs for entitled tenants", () => {
    const allIds: string[] = [];
    for (const [schema, rows, ids] of fixtureSets) {
      for (const row of rows) {
        expect(schema.safeParse(row).error, row.id).toBeUndefined();
        expect(tenants.has(row.tenantId), row.id).toBe(true);
        const group = row.tenantId === TENANT.riverside ? "rv" : "nb";
        const tenantIds = Object.entries(ids).find(([key]) => key === group)?.[1];
        expect(Object.values(tenantIds ?? {})).toContain(row.id);
        allIds.push(row.id);
      }
      expect(rows.map((row) => row.id).sort()).toEqual(
        Object.values(ids)
          .flatMap((group) => Object.values(group))
          .sort(),
      );
    }
    expect(new Set(allIds).size).toBe(allIds.length);
    expect(new Set(PLACEMENT_DRIVES.map((row) => row.tenantId))).toEqual(tenants);
  });

  it("covers recruiters and drives with tenant programmes and CTC currency", () => {
    for (const tenantId of tenants) {
      const rows = RECRUITERS.filter((row) => row.tenantId === tenantId);
      expect(rows.length).toBeGreaterThanOrEqual(2);
      expect(rows.length).toBeLessThanOrEqual(3);
    }
    expect(RECRUITERS.some((row) => row.status === "blocked")).toBe(true);
    expect(new Set(PLACEMENT_DRIVES.map((row) => row.status))).toEqual(
      new Set(PlacementDriveStatusSchema.options),
    );
    expect(new Set(PLACEMENT_DRIVES.map((row) => row.mode))).toEqual(
      new Set(PlacementDriveModeSchema.options),
    );
    expect(PLACEMENT_DRIVES.some((row) => row.eligibility.minGradePointBps !== null)).toBe(true);
    expect(PLACEMENT_DRIVES.some((row) => row.eligibility.minGradePointBps === null)).toBe(true);
    expect(PLACEMENT_DRIVES.some((row) => row.ctcMin === null && row.ctcMax === null)).toBe(true);
    expect(PLACEMENT_DRIVES.some((row) => row.ctcMin !== null && row.ctcMax !== null)).toBe(true);
    for (const drive of PLACEMENT_DRIVES) {
      expect(recruiters.get(drive.recruiterId)).toMatchObject({ tenantId: drive.tenantId });
      expect(drive.eligibility.programmeIds).toEqual([
        drive.tenantId === TENANT.riverside ? PROGRAM.riverside : PROGRAM.northbridge,
      ]);
      if (drive.currency !== null) expectCurrency(drive.currency, drive.tenantId);
    }
  });

  it("covers all application statuses with same-tenant learners and human decisions", () => {
    expect(new Set(PLACEMENT_APPLICATIONS.map((row) => row.status))).toEqual(
      new Set(PlacementApplicationStatusSchema.options),
    );
    for (const application of PLACEMENT_APPLICATIONS) {
      const drive = drives.get(application.driveId);
      expect(drive).toMatchObject({ tenantId: application.tenantId });
      expect(application.currentRound).toBeLessThanOrEqual(drive?.rounds.length ?? -1);
      expectLearner(application.learnerId, application.tenantId);
      if (application.decidedByStaffProfileId) {
        expectStaff(application.decidedByStaffProfileId, application.tenantId);
      }
    }
  });

  it("covers all offer statuses on selected applications and within the drive range", () => {
    expect(new Set(PLACEMENT_OFFERS.map((row) => row.status))).toEqual(
      new Set(PlacementOfferStatusSchema.options),
    );
    for (const offer of PLACEMENT_OFFERS) {
      const application = applications.get(offer.applicationId);
      expect(application).toMatchObject({ tenantId: offer.tenantId, status: "selected" });
      const drive = drives.get(application?.driveId ?? "");
      expect(drive?.roles).toContain(offer.role);
      expectCurrency(offer.currency, offer.tenantId);
      if (drive?.ctcMin != null) expect(offer.ctcAnnual).toBeGreaterThanOrEqual(drive.ctcMin);
      if (drive?.ctcMax != null) expect(offer.ctcAnnual).toBeLessThanOrEqual(drive.ctcMax);
      if (drive?.currency != null) expect(offer.currency).toBe(drive.currency);
    }
  });

  it("ties guidance and AI suggestions to the tenant, learner, application and decider", () => {
    expect(GUIDANCE_SESSIONS).toHaveLength(3);
    expect(GUIDANCE_SESSIONS.some((row) => row.notes === null)).toBe(true);
    expect(GUIDANCE_SESSIONS.some((row) => row.nextStep === null)).toBe(true);
    for (const session of GUIDANCE_SESSIONS) {
      expectLearner(session.learnerId, session.tenantId);
      expectStaff(session.counsellorStaffProfileId, session.tenantId);
    }
    expect(RESUME_REVIEWS).toHaveLength(2);
    expect(RESUME_REVIEWS.some((row) => row.applicationId === null)).toBe(true);
    expect(RESUME_REVIEWS.some((row) => row.applicationId !== null)).toBe(true);
    for (const review of RESUME_REVIEWS) {
      expectLearner(review.learnerId, review.tenantId);
      if (review.applicationId) {
        expect(applications.get(review.applicationId)).toMatchObject({
          tenantId: review.tenantId,
          learnerId: review.learnerId,
        });
      }
    }
    expect(new Set(JOB_MATCHES.map((row) => row.band))).toEqual(
      new Set(JobMatchBandSchema.options),
    );
    expect(new Set(JOB_MATCHES.map((row) => row.decision))).toEqual(
      new Set(JobMatchDecisionSchema.options),
    );
    for (const match of JOB_MATCHES) {
      expectLearner(match.learnerId, match.tenantId);
      expect(drives.get(match.driveId)).toMatchObject({ tenantId: match.tenantId });
      if (match.decidedByStaffProfileId) expectStaff(match.decidedByStaffProfileId, match.tenantId);
    }
  });

  it("uses example domains and contains no phone numbers or eight-digit strings", () => {
    for (const recruiter of RECRUITERS) {
      expect(recruiter.contactEmail).toMatch(/@example\.(com|org)$/);
      if (recruiter.website) {
        expect(new URL(recruiter.website).hostname).toBe("example.com");
        expect(new URL(recruiter.website).protocol).toBe("https:");
      }
    }
    const serialized = JSON.stringify(fixtureSets.map(([, rows]) => rows));
    expect(serialized).not.toMatch(/\d{8,}/);
    expect(serialized).not.toMatch(
      /\+\d[\d ()-]{5,}\d|"(?:\(\d{2,4}\)|\d{2,4})[ -]\d{3}[ -]\d{4}"/,
    );
  });
});
