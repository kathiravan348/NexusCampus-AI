import type { AidEligibilityMatch, AidSponsorReport } from "@nexus/contracts";
import { AID_APPLICATIONS, AID_SPONSORS } from "./aid";
import { STAFF_EMPLOYMENTS } from "./hr";
import {
  AID_APPLICATION,
  AID_ELIGIBILITY_MATCH,
  AID_FILE,
  AID_PROGRAMME,
  AID_SPONSOR,
  AID_SPONSOR_REPORT,
} from "./ids-stage5-aid";
import { STAFF_EMPLOYMENT as STAFF } from "./ids-stage5-people";
import { CREATED_AT, INSTITUTIONS, UPDATED_AT } from "./tenants";

const stamps = { createdAt: CREATED_AT, updatedAt: UPDATED_AT } as const;

function staffProfileId(employmentId: string) {
  const row = STAFF_EMPLOYMENTS.find((item) => item.id === employmentId);
  if (!row) throw new Error(`Missing staff employment ${employmentId}`);
  return row.staffProfileId;
}

type ReportBase = Pick<AidSponsorReport, "awardCount" | "disbursedAmount" | "status">;
type ReportExtras = Partial<Pick<AidSponsorReport, "fileId" | "sharedAt">>;
type ReportDetails = ReportBase & ReportExtras & { sharedBy?: string };

function sponsorReport(id: string, sponsorId: string, details: ReportDetails): AidSponsorReport {
  const sponsor = AID_SPONSORS.find((item) => item.id === sponsorId);
  if (!sponsor) throw new Error(`Missing aid sponsor ${sponsorId}`);
  const institution = INSTITUTIONS.find((item) => item.tenantId === sponsor.tenantId);
  if (!institution) throw new Error(`Missing institution for ${sponsor.tenantId}`);
  return {
    id,
    tenantId: sponsor.tenantId,
    sponsorId,
    periodStart: "2026-09-01",
    periodEnd: "2026-11-30",
    currency: institution.locale.currency,
    awardCount: details.awardCount,
    disbursedAmount: details.disbursedAmount,
    status: details.status,
    fileId: details.fileId ?? null,
    sharedByStaffProfileId: details.sharedBy ? staffProfileId(details.sharedBy) : null,
    sharedAt: details.sharedAt ?? null,
    ...stamps,
  };
}

export const AID_SPONSOR_REPORTS: readonly AidSponsorReport[] = [
  sponsorReport(AID_SPONSOR_REPORT.lsShared, AID_SPONSOR.lsNgo, {
    awardCount: 1,
    disbursedAmount: 300_000,
    status: "shared",
    fileId: AID_FILE.repLsShared,
    sharedBy: STAFF.lsPriya,
    sharedAt: "2026-12-01T10:00:00Z",
  }),
  sponsorReport(AID_SPONSOR_REPORT.rvDraft, AID_SPONSOR.rvGov, {
    awardCount: 1,
    disbursedAmount: 0,
    status: "draft",
  }),
  sponsorReport(AID_SPONSOR_REPORT.nbDraft, AID_SPONSOR.nbDonor, {
    awardCount: 1,
    disbursedAmount: 0,
    status: "draft",
  }),
  sponsorReport(AID_SPONSOR_REPORT.axShared, AID_SPONSOR.axCsr, {
    awardCount: 1,
    disbursedAmount: 250_000,
    status: "shared",
    fileId: AID_FILE.repAxShared,
    sharedBy: STAFF.axKarthik,
    sharedAt: "2026-12-02T11:00:00Z",
  }),
  sponsorReport(AID_SPONSOR_REPORT.hmShared, AID_SPONSOR.hmInst, {
    awardCount: 1,
    disbursedAmount: 60_000,
    status: "shared",
    fileId: AID_FILE.repHmShared,
    sharedBy: STAFF.hmWeiLing,
    sharedAt: "2026-12-03T09:00:00Z",
  }),
];

type MatchBase = Pick<
  AidEligibilityMatch,
  "suggestedProgrammeIds" | "reasons" | "createdAt" | "decision"
>;
type MatchDetails = MatchBase & { decidedBy?: string; decidedAt?: string };

function eligibilityMatch(
  id: string,
  applicationId: string,
  details: MatchDetails,
): AidEligibilityMatch {
  const app = AID_APPLICATIONS.find((item) => item.id === applicationId);
  if (!app) throw new Error(`Missing aid application ${applicationId}`);
  return {
    id,
    tenantId: app.tenantId,
    applicationId,
    aiGenerated: true,
    suggestedProgrammeIds: details.suggestedProgrammeIds,
    reasons: details.reasons,
    createdAt: details.createdAt,
    decision: details.decision,
    decidedByStaffProfileId: details.decidedBy ? staffProfileId(details.decidedBy) : null,
    decidedAt: details.decidedAt ?? null,
  };
}

export const AID_ELIGIBILITY_MATCHES: readonly AidEligibilityMatch[] = [
  eligibilityMatch(AID_ELIGIBILITY_MATCH.lsAccepted, AID_APPLICATION.lsApproved, {
    suggestedProgrammeIds: [AID_PROGRAMME.lsNeed],
    reasons: [
      "Enrolled for the active academic year within the programme application window.",
      "Submitted required documentation for a means-tested fee support programme.",
    ],
    createdAt: "2026-09-06T09:00:00Z",
    decision: "accepted",
    decidedBy: STAFF.lsPriya,
    decidedAt: "2026-09-10T10:30:00Z",
  }),
  eligibilityMatch(AID_ELIGIBILITY_MATCH.rvPending, AID_APPLICATION.rvSubmitted, {
    suggestedProgrammeIds: [AID_PROGRAMME.rvSports, AID_PROGRAMME.rvNeed],
    reasons: [
      "Enrolment period matches the open application window for both programmes.",
      "Attendance record meets the 85 percent renewal threshold.",
    ],
    createdAt: "2026-09-21T09:00:00Z",
    decision: "pending",
  }),
  eligibilityMatch(AID_ELIGIBILITY_MATCH.nbPending, AID_APPLICATION.nbUnderReview, {
    suggestedProgrammeIds: [AID_PROGRAMME.nbMerit, AID_PROGRAMME.nbNeed],
    reasons: [
      "Academic record aligns with the merit award minimum GPA criterion.",
      "Application was submitted within the published semester dates.",
    ],
    createdAt: "2026-09-16T14:00:00Z",
    decision: "pending",
  }),
  eligibilityMatch(AID_ELIGIBILITY_MATCH.axRejected, AID_APPLICATION.axRejected, {
    suggestedProgrammeIds: [AID_PROGRAMME.axCategory],
    reasons: [
      "Enrolled in an eligible coaching batch during the open window.",
      "Attendance record meets the programme minimum requirement.",
    ],
    createdAt: "2026-09-09T10:00:00Z",
    decision: "rejected",
    decidedBy: STAFF.axKarthik,
    decidedAt: "2026-09-15T11:00:00Z",
  }),
  eligibilityMatch(AID_ELIGIBILITY_MATCH.hmAccepted, AID_APPLICATION.hmApprovedActive, {
    suggestedProgrammeIds: [AID_PROGRAMME.hmOther],
    reasons: [
      "Enrolled learner applying within the annual stipend window.",
      "Application includes required supporting documents.",
    ],
    createdAt: "2026-09-05T08:00:00Z",
    decision: "accepted",
    decidedBy: STAFF.hmWeiLing,
    decidedAt: "2026-09-10T09:00:00Z",
  }),
];
