import * as C from "@nexus/contracts";
import { expect, it } from "vitest";
import * as A from "./aid";
import * as W from "./aid-awards";
import { ACADEMIC_CALENDARS } from "./calendars";
import { STAFF_EMPLOYMENTS } from "./hr";
import { TENANT } from "./ids";
import { LEARNERS } from "./learner-records";
import { FEE_INVOICES } from "./ops-fees";
import { ROLE_PROFILES } from "./role-profiles";
import { CAMPUSES, DEMO_TENANTS, INSTITUTIONS } from "./tenants";

type TenantRow = { tenantId: string; id: string };
type Parser = { safeParse(value: unknown): { error?: unknown } };

const sets: [string, Parser, readonly TenantRow[]][] = [
  ["sponsors", C.AidSponsorSchema, A.AID_SPONSORS],
  ["programmes", C.AidProgrammeSchema, A.AID_PROGRAMMES],
  ["applications", C.AidApplicationSchema, A.AID_APPLICATIONS],
  ["means tests", C.AidMeansTestSchema, A.AID_MEANS_TESTS],
  ["awards", C.AidAwardSchema, W.AID_AWARDS],
  ["renewal checks", C.AidRenewalCheckSchema, W.AID_RENEWAL_CHECKS],
  ["disbursements", C.AidDisbursementSchema, W.AID_DISBURSEMENTS],
  ["sponsor reports", C.AidSponsorReportSchema, W.AID_SPONSOR_REPORTS],
  ["eligibility matches", C.AidEligibilityMatchSchema, W.AID_ELIGIBILITY_MATCHES],
];

function ref<T extends TenantRow>(rows: readonly T[], id: string, tenantId: string): T {
  const row = rows.find((candidate) => candidate.id === id && candidate.tenantId === tenantId);
  if (!row) throw new Error(`Missing fixture reference ${id} in ${tenantId}`);
  return row;
}

function staffRef(id: string | null, tenantId: string) {
  if (id === null) return;
  const profile = ref(ROLE_PROFILES, id, tenantId);
  expect(profile.kind).toBe("staff");
  ref(INSTITUTIONS, profile.institutionId, tenantId);
  if (profile.campusId) {
    expect(ref(CAMPUSES, profile.campusId, tenantId).institutionId).toBe(profile.institutionId);
  }
  expect(
    STAFF_EMPLOYMENTS.some((row) => row.staffProfileId === id && row.tenantId === tenantId),
  ).toBe(true);
}

function unique(keys: readonly string[]) {
  expect(new Set(keys).size).toBe(keys.length);
}

function covers<T, K extends keyof T>(rows: readonly T[], key: K, expected: readonly T[K][]) {
  expect(new Set(rows.map((row) => row[key]))).toEqual(new Set(expected));
}

function datesInYear(tenantId: string, ...values: (string | null)[]) {
  const calendar = ACADEMIC_CALENDARS.find((row) => row.tenantId === tenantId);
  if (!calendar) throw new Error(`Missing calendar for ${tenantId}`);
  for (const value of values) {
    if (value === null) continue;
    const date = value.slice(0, 10);
    expect(date >= calendar.startsOn && date <= calendar.endsOn, `${tenantId}: ${date}`).toBe(true);
  }
}

function currencyOf(tenantId: string) {
  const institution = INSTITUTIONS.find((row) => row.tenantId === tenantId);
  if (!institution) throw new Error(`Missing institution for ${tenantId}`);
  return institution.locale.currency;
}

it.each(sets)("%s parse, have unique IDs and hold no URLs or emails", (_name, schema, rows) => {
  expect(rows.length).toBeGreaterThan(0);
  unique(rows.map((row) => row.id));
  for (const row of rows) {
    expect(DEMO_TENANTS.some((tenant) => tenant.tenantId === row.tenantId)).toBe(true);
    expect(schema.safeParse(row).error, row.id).toBeUndefined();
    expect(JSON.stringify(row), row.id).not.toMatch(/(?:[a-z][a-z\d+.-]*:\/\/|www\.|@)/i);
  }
});

it("covers every demo tenant and every M87 enum variant", () => {
  for (const [, , rows] of sets) {
    expect(new Set(rows.map((row) => row.tenantId))).toEqual(new Set(Object.values(TENANT)));
  }
  covers(A.AID_SPONSORS, "kind", C.AidSponsorSchema.shape.kind.options);
  covers(A.AID_PROGRAMMES, "kind", C.AidProgrammeSchema.shape.kind.options);
  covers(A.AID_APPLICATIONS, "status", C.AidApplicationSchema.shape.status.options);
  covers(A.AID_MEANS_TESTS, "incomeBand", C.AidMeansTestSchema.shape.incomeBand.options);
  covers(W.AID_AWARDS, "status", C.AidAwardSchema.shape.status.options);
  covers(W.AID_RENEWAL_CHECKS, "result", C.AidRenewalCheckSchema.shape.result.options);
  covers(W.AID_DISBURSEMENTS, "method", C.AidDisbursementSchema.shape.method.options);
  covers(W.AID_DISBURSEMENTS, "status", C.AidDisbursementSchema.shape.status.options);
  covers(W.AID_SPONSOR_REPORTS, "status", C.AidSponsorReportSchema.shape.status.options);
  covers(W.AID_ELIGIBILITY_MATCHES, "decision", C.AidEligibilityMatchSchema.shape.decision.options);
});

it("links sponsors, programmes, applications and means tests within each tenant", () => {
  expect(A.AID_PROGRAMMES.some((row) => row.sponsorId === null)).toBe(true);
  expect(A.AID_PROGRAMMES.some((row) => row.sponsorId !== null)).toBe(true);
  for (const programme of A.AID_PROGRAMMES) {
    if (programme.institutionId !== null) {
      ref(INSTITUTIONS, programme.institutionId, programme.tenantId);
    }
    if (programme.sponsorId !== null) ref(A.AID_SPONSORS, programme.sponsorId, programme.tenantId);
    expect(programme.currency).toBe(currencyOf(programme.tenantId));
    datesInYear(programme.tenantId, programme.opensOn, programme.closesOn);
  }
  for (const app of A.AID_APPLICATIONS) {
    ref(A.AID_PROGRAMMES, app.programmeId, app.tenantId);
    ref(LEARNERS, app.learnerId, app.tenantId);
    ref(ACADEMIC_CALENDARS, app.academicYearId, app.tenantId);
    staffRef(app.decidedByStaffProfileId, app.tenantId);
    datesInYear(app.tenantId, app.submittedAt, app.decidedAt);
  }
  unique(A.AID_MEANS_TESTS.map((row) => row.applicationId));
  for (const test of A.AID_MEANS_TESTS) {
    const app = ref(A.AID_APPLICATIONS, test.applicationId, test.tenantId);
    const programme = ref(A.AID_PROGRAMMES, app.programmeId, test.tenantId);
    expect(programme.meansTested).toBe(true);
    expect(test.currency).toBe(currencyOf(test.tenantId));
    staffRef(test.assessedByStaffProfileId, test.tenantId);
    datesInYear(test.tenantId, test.assessedAt);
  }
});

it("links awards, renewals, disbursements, reports and AI matches per tenant", () => {
  unique(W.AID_AWARDS.map((row) => row.applicationId));
  for (const award of W.AID_AWARDS) {
    const app = ref(A.AID_APPLICATIONS, award.applicationId, award.tenantId);
    const programme = ref(A.AID_PROGRAMMES, award.programmeId, award.tenantId);
    expect(app.status).toBe("approved");
    expect(award.programmeId).toBe(app.programmeId);
    expect(award.learnerId).toBe(app.learnerId);
    expect(award.academicYearId).toBe(app.academicYearId);
    expect(award.currency).toBe(programme.currency);
    expect(award.amount).toBeLessThanOrEqual(programme.maxAwardAmount);
    ref(LEARNERS, award.learnerId, award.tenantId);
    ref(ACADEMIC_CALENDARS, award.academicYearId, award.tenantId);
    staffRef(award.offeredByStaffProfileId, award.tenantId);
    datesInYear(award.tenantId, award.offeredAt, award.respondedAt);
  }
  for (const renewal of W.AID_RENEWAL_CHECKS) {
    const award = ref(W.AID_AWARDS, renewal.awardId, renewal.tenantId);
    const programme = ref(A.AID_PROGRAMMES, award.programmeId, renewal.tenantId);
    expect(programme.renewal).not.toBeNull();
    expect(renewal.academicYearId).toBe(award.academicYearId);
    ref(ACADEMIC_CALENDARS, renewal.academicYearId, renewal.tenantId);
    staffRef(renewal.decidedByStaffProfileId, renewal.tenantId);
    datesInYear(renewal.tenantId, renewal.decidedAt);
  }
  for (const d of W.AID_DISBURSEMENTS) {
    const award = ref(W.AID_AWARDS, d.awardId, d.tenantId);
    expect(d.currency).toBe(award.currency);
    expect(d.amount).toBeLessThanOrEqual(award.amount);
    if (d.method === "fee_credit") {
      expect(d.feeInvoiceId).not.toBeNull();
      if (d.feeInvoiceId !== null) {
        const invoice = ref(FEE_INVOICES, d.feeInvoiceId, d.tenantId);
        expect(invoice.learnerId).toBe(award.learnerId);
        expect(invoice.currency).toBe(d.currency);
      }
    }
    datesInYear(d.tenantId, d.scheduledOn, d.postedAt);
  }
  for (const report of W.AID_SPONSOR_REPORTS) {
    ref(A.AID_SPONSORS, report.sponsorId, report.tenantId);
    expect(report.currency).toBe(currencyOf(report.tenantId));
    const programmeIds = new Set(
      A.AID_PROGRAMMES.filter((row) => row.sponsorId === report.sponsorId).map((row) => row.id),
    );
    const sponsorAwards = W.AID_AWARDS.filter((row) => programmeIds.has(row.programmeId));
    const awardIds = new Set(sponsorAwards.map((row) => row.id));
    const postedTotal = W.AID_DISBURSEMENTS.filter(
      (row) => awardIds.has(row.awardId) && row.status === "posted",
    ).reduce((sum, row) => sum + row.amount, 0);
    expect(report.awardCount).toBe(sponsorAwards.length);
    expect(report.disbursedAmount).toBe(postedTotal);
    staffRef(report.sharedByStaffProfileId, report.tenantId);
    datesInYear(report.tenantId, report.periodStart, report.periodEnd, report.sharedAt);
  }
  const protectedTraits =
    /\b(caste|religion|gender|income|salary|rupee|dollar|pound|age|disability|marital)\b/i;
  for (const match of W.AID_ELIGIBILITY_MATCHES) {
    ref(A.AID_APPLICATIONS, match.applicationId, match.tenantId);
    for (const programmeId of match.suggestedProgrammeIds) {
      ref(A.AID_PROGRAMMES, programmeId, match.tenantId);
    }
    for (const reason of match.reasons ?? []) {
      expect(reason, match.id).not.toMatch(protectedTraits);
    }
    staffRef(match.decidedByStaffProfileId, match.tenantId);
    datesInYear(match.tenantId, match.createdAt, match.decidedAt);
  }
});
