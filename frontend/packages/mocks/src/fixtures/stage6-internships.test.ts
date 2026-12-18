import {
  EmployerReviewChannelSchema,
  EmployerReviewSchema,
  InternshipKindSchema,
  InternshipSchema,
  InternshipStatusSchema,
  LogbookEntrySchema,
  LogbookEntryStatusSchema,
  LogbookSummarySchema,
} from "@nexus/contracts";
import { describe, expect, it } from "vitest";
import { PERSON, TENANT } from "./ids";
import { LEARNER } from "./ids-stage3";
import * as IDS from "./ids-stage6-internships";
import { INTERNSHIPS, LOGBOOK_ENTRIES } from "./internships";
import { EMPLOYER_REVIEWS, LOGBOOK_SUMMARIES } from "./internships-2";
import { RECRUITERS } from "./placement";
import { ROLE_PROFILES } from "./role-profiles";
import { INSTITUTIONS } from "./tenants";
import { GATE_STAFF } from "./visitors-gate";

const fixtureSets = [
  [InternshipSchema, INTERNSHIPS, IDS.INTERNSHIP],
  [LogbookEntrySchema, LOGBOOK_ENTRIES, IDS.LOGBOOK_ENTRY],
  [EmployerReviewSchema, EMPLOYER_REVIEWS, IDS.EMPLOYER_REVIEW],
  [LogbookSummarySchema, LOGBOOK_SUMMARIES, IDS.LOGBOOK_SUMMARY],
] as const;

const tenantId = TENANT.northbridge;
const internships = new Map(INTERNSHIPS.map((row) => [row.id, row]));
const learnerPeople = new Map<string, string>(
  (Object.keys(LEARNER) as (keyof typeof LEARNER)[]).map((key) => [LEARNER[key], PERSON[key]]),
);

function expectStaff(id: string) {
  expect(id).toBe(GATE_STAFF.nb);
  expect(ROLE_PROFILES.find((row) => row.id === id)).toMatchObject({ tenantId, kind: "staff" });
}

describe("Stage 6 M68 fixtures (NEX-549)", () => {
  it("parses all rows and uses unique stable Northbridge IDs", () => {
    const allIds: string[] = [];
    for (const [schema, rows, ids] of fixtureSets) {
      expect(rows.map((row) => row.id).sort()).toEqual(Object.values(ids.nb).sort());
      for (const row of rows) {
        expect(schema.safeParse(row).error, row.id).toBeUndefined();
        expect(row.tenantId).toBe(tenantId);
        allIds.push(row.id);
      }
    }
    expect(new Set(allIds).size).toBe(allIds.length);
  });

  it("covers kinds and statuses with same-tenant learners, mentors and recruiters", () => {
    expect(INTERNSHIPS.map((row) => row.status).sort()).toEqual(
      [...InternshipStatusSchema.options].sort(),
    );
    expect(new Set(INTERNSHIPS.map((row) => row.kind))).toEqual(
      new Set(InternshipKindSchema.options),
    );
    expect(INTERNSHIPS.map((row) => row.learnerId).sort()).toEqual(
      [LEARNER.nbJordan, LEARNER.nbSofia, LEARNER.nbAiden, LEARNER.nbNora].sort(),
    );
    expect(INTERNSHIPS.filter((row) => row.recruiterId !== null)).toHaveLength(2);
    expect(INTERNSHIPS.some((row) => row.credits === null)).toBe(true);
    expect(INTERNSHIPS.some((row) => row.credits !== null)).toBe(true);
    expect(INTERNSHIPS.some((row) => row.stipendMonthly === null && row.currency === null)).toBe(
      true,
    );
    expect(INTERNSHIPS.some((row) => row.stipendMonthly !== null)).toBe(true);
    for (const row of INTERNSHIPS) {
      expect(
        ROLE_PROFILES.some(
          (profile) =>
            profile.personId === learnerPeople.get(row.learnerId) &&
            profile.tenantId === row.tenantId &&
            profile.kind === "learner",
        ),
      ).toBe(true);
      expectStaff(row.mentorStaffProfileId);
      expect(row.endsOn > row.startsOn).toBe(true);
      if (row.recruiterId !== null) {
        expect(RECRUITERS.find((recruiter) => recruiter.id === row.recruiterId)).toMatchObject({
          tenantId: row.tenantId,
          name: row.hostName,
        });
      }
      if (row.stipendMonthly !== null) {
        expect(Number.isInteger(row.stipendMonthly)).toBe(true);
        expect(row.currency).toBe("USD");
        expect(row.currency).toBe(
          INSTITUTIONS.find((institution) => institution.tenantId === tenantId)?.locale.currency,
        );
      }
    }
  });

  it("covers unique logbook weeks and client IDs on active and completed internships", () => {
    expect(LOGBOOK_ENTRIES).toHaveLength(6);
    expect(new Set(LOGBOOK_ENTRIES.map((row) => row.status))).toEqual(
      new Set(LogbookEntryStatusSchema.options),
    );
    expect(new Set(LOGBOOK_ENTRIES.map((row) => row.clientId)).size).toBe(LOGBOOK_ENTRIES.length);
    expect(LOGBOOK_ENTRIES.filter((row) => row.deviceId !== null)).toHaveLength(1);
    const weeks = new Set<string>();
    const internshipStatuses = new Set<string>();
    for (const entry of LOGBOOK_ENTRIES) {
      const internship = internships.get(entry.internshipId);
      expect(internship).toMatchObject({ tenantId: entry.tenantId });
      expect(["active", "completed"]).toContain(internship?.status);
      internshipStatuses.add(internship?.status ?? "");
      expect(entry.weekStarting >= (internship?.startsOn ?? "")).toBe(true);
      expect(entry.weekStarting <= (internship?.endsOn ?? "")).toBe(true);
      expect(new Date(entry.weekStarting).getUTCDay()).toBe(1);
      const key = `${entry.internshipId}:${entry.weekStarting}`;
      expect(weeks.has(key)).toBe(false);
      weeks.add(key);
    }
    expect(internshipStatuses).toEqual(new Set(["active", "completed"]));
  });

  it("includes mid and final employer reviews with work criteria", () => {
    expect(EMPLOYER_REVIEWS).toHaveLength(3);
    expect(new Set(EMPLOYER_REVIEWS.map((row) => row.submittedVia))).toEqual(
      new Set(EmployerReviewChannelSchema.options),
    );
    expect(EMPLOYER_REVIEWS.some((row) => row.recommendHire === true)).toBe(true);
    expect(EMPLOYER_REVIEWS.some((row) => row.recommendHire === null)).toBe(true);
    expect(EMPLOYER_REVIEWS.some((row) => row.comments === null)).toBe(true);
    for (const review of EMPLOYER_REVIEWS) {
      expect(internships.get(review.internshipId)).toMatchObject({ tenantId: review.tenantId });
      expect(review.ratings.length).toBeGreaterThanOrEqual(2);
      expect(review.ratings.length).toBeLessThanOrEqual(4);
      expect(new Set(review.ratings.map((rating) => rating.criterion)).size).toBe(
        review.ratings.length,
      );
    }
    const stages = (status: string) =>
      EMPLOYER_REVIEWS.filter((row) => internships.get(row.internshipId)?.status === status)
        .map((row) => row.stage)
        .sort();
    expect(stages("active")).toEqual(["mid"]);
    expect(stages("completed")).toEqual(["final", "mid"]);
  });

  it("ties AI summaries to logbook weeks and human decisions", () => {
    expect(LOGBOOK_SUMMARIES.map((row) => row.decision).sort()).toEqual([
      "accepted",
      "pending",
      "rejected",
    ]);
    for (const summary of LOGBOOK_SUMMARIES) {
      expect(internships.get(summary.internshipId)).toMatchObject({ tenantId: summary.tenantId });
      const weeks = LOGBOOK_ENTRIES.filter((row) => row.internshipId === summary.internshipId).map(
        (row) => row.weekStarting,
      );
      expect(weeks).toContain(summary.fromWeek);
      expect(weeks).toContain(summary.toWeek);
      expect(summary.aiGenerated).toBe(true);
      expect(summary.summary).not.toMatch(/grade|score|mark/i);
      expect(summary.reasons.join(" ")).not.toMatch(/grade|score|mark/i);
      const decided = summary.decision !== "pending";
      expect(summary.decidedByStaffProfileId !== null).toBe(decided);
      expect(summary.decidedAt !== null).toBe(decided);
      if (summary.decidedByStaffProfileId !== null) expectStaff(summary.decidedByStaffProfileId);
      if (summary.decidedAt !== null) expect(summary.decidedAt >= summary.createdAt).toBe(true);
      expect(summary.fromWeek <= summary.toWeek).toBe(true);
    }
  });

  it("uses fictional email domains and avoids phone numbers and long digit strings", () => {
    for (const row of INTERNSHIPS) {
      expect(row.supervisorEmail).toMatch(/@example\.(com|org)$/);
    }
    const serialized = JSON.stringify(
      fixtureSets.map(([, rows]) => rows),
      (key, value: unknown) => (key === "clientId" ? undefined : value),
    );
    expect(serialized).not.toMatch(/\d{8,}/);
    expect(serialized).not.toMatch(
      /\+\d[\d ()-]{5,}\d|"(?:\(\d{2,4}\)|\d{2,4})[ -]\d{3}[ -]\d{4}"/,
    );
  });
});
