import type { AidApplication, AidMeansTest } from "@nexus/contracts";
import { ACADEMIC_CALENDARS } from "./calendars";
import { STAFF_EMPLOYMENTS } from "./hr";
import { LEARNER } from "./ids-stage3";
import { AID_APPLICATION, AID_FILE, AID_MEANS_TEST, AID_PROGRAMME } from "./ids-stage5-aid";
import { STAFF_EMPLOYMENT as STAFF } from "./ids-stage5-people";
import { LEARNERS } from "./learner-records";
import { CREATED_AT, INSTITUTIONS, UPDATED_AT } from "./tenants";

const stamps = { createdAt: CREATED_AT, updatedAt: UPDATED_AT } as const;

function institutionFor(tenantId: string) {
  const row = INSTITUTIONS.find((item) => item.tenantId === tenantId);
  if (!row) throw new Error(`Missing institution for ${tenantId}`);
  return row;
}

function calendarFor(tenantId: string) {
  const row = ACADEMIC_CALENDARS.find((item) => item.tenantId === tenantId);
  if (!row) throw new Error(`Missing calendar for ${tenantId}`);
  return row;
}

function staffProfileId(employmentId: string) {
  const row = STAFF_EMPLOYMENTS.find((item) => item.id === employmentId);
  if (!row) throw new Error(`Missing staff employment ${employmentId}`);
  return row.staffProfileId;
}

function learnerFor(id: string) {
  const row = LEARNERS.find((item) => item.id === id);
  if (!row) throw new Error(`Missing learner ${id}`);
  return row;
}

type ApplicationExtras = Partial<
  Pick<
    AidApplication,
    "statement" | "documentFileIds" | "submittedAt" | "decidedAt" | "decisionNote"
  >
>;
type ApplicationDetails = ApplicationExtras & { decidedBy?: string };

function application(
  id: string,
  programmeId: string,
  learnerId: string,
  status: AidApplication["status"],
  details: ApplicationDetails = {},
): AidApplication {
  const learner = learnerFor(learnerId);
  return {
    id,
    tenantId: learner.tenantId,
    programmeId,
    learnerId,
    academicYearId: calendarFor(learner.tenantId).id,
    status,
    statement: details.statement ?? null,
    documentFileIds: details.documentFileIds ?? [],
    submittedAt: details.submittedAt ?? null,
    decidedByStaffProfileId: details.decidedBy ? staffProfileId(details.decidedBy) : null,
    decidedAt: details.decidedAt ?? null,
    decisionNote: details.decisionNote ?? null,
    ...stamps,
  };
}

export const AID_APPLICATIONS: readonly AidApplication[] = [
  application(AID_APPLICATION.lsApproved, AID_PROGRAMME.lsNeed, LEARNER.lsKavya, "approved", {
    statement: "Requesting term tuition support for early years enrolment.",
    documentFileIds: [AID_FILE.appLsApproved],
    submittedAt: "2026-09-05T09:00:00Z",
    decidedBy: STAFF.lsPriya,
    decidedAt: "2026-09-12T11:00:00Z",
    decisionNote: "Meets enrolment and programme criteria.",
  }),
  application(AID_APPLICATION.lsDraft, AID_PROGRAMME.lsNeed, LEARNER.lsAnaya, "draft", {
    statement: "Draft application for term fee support.",
  }),
  application(
    AID_APPLICATION.rvApprovedSuspended,
    AID_PROGRAMME.rvSports,
    LEARNER.rvOliver,
    "approved",
    {
      statement: "Applying for the school sports bursary for the autumn and spring terms.",
      documentFileIds: [AID_FILE.appRvSuspended],
      submittedAt: "2026-09-06T09:30:00Z",
      decidedBy: STAFF.rvHelen,
      decidedAt: "2026-09-14T14:00:00Z",
      decisionNote: "Confirmed squad participation and attendance standing.",
    },
  ),
  application(AID_APPLICATION.rvApprovedOffered, AID_PROGRAMME.rvNeed, LEARNER.rvMia, "approved", {
    statement: "Requesting term family assistance toward school fees.",
    documentFileIds: [AID_FILE.appRvOffered],
    submittedAt: "2026-09-10T10:00:00Z",
    decidedBy: STAFF.rvHelen,
    decidedAt: "2026-09-18T15:00:00Z",
    decisionNote: "Approved for term family assistance.",
  }),
  application(AID_APPLICATION.rvSubmitted, AID_PROGRAMME.rvSports, LEARNER.rvLeo, "submitted", {
    statement: "Applying for athletics kit and term bursary support.",
    documentFileIds: [AID_FILE.appRvSubmitted],
    submittedAt: "2026-09-20T10:30:00Z",
  }),
  application(
    AID_APPLICATION.nbApprovedAccepted,
    AID_PROGRAMME.nbMerit,
    LEARNER.nbJordan,
    "approved",
    {
      statement: "Applying for the annual academic merit scholarship in computer science.",
      documentFileIds: [AID_FILE.appNbAccepted],
      submittedAt: "2026-09-02T13:00:00Z",
      decidedBy: STAFF.nbRobert,
      decidedAt: "2026-09-10T16:00:00Z",
      decisionNote: "Academic standing exceeds merit threshold.",
    },
  ),
  application(
    AID_APPLICATION.nbApprovedDeclined,
    AID_PROGRAMME.nbNeed,
    LEARNER.nbSofia,
    "approved",
    {
      statement: "Applying for semester tuition support under the opportunity grant.",
      documentFileIds: [AID_FILE.appNbDeclined],
      submittedAt: "2026-09-04T14:00:00Z",
      decidedBy: STAFF.nbRobert,
      decidedAt: "2026-09-12T15:30:00Z",
      decisionNote: "Eligible under opportunity grant criteria.",
    },
  ),
  application(
    AID_APPLICATION.nbUnderReview,
    AID_PROGRAMME.nbMerit,
    LEARNER.nbAiden,
    "under_review",
    {
      statement: "Applying for the second-year academic merit award.",
      documentFileIds: [AID_FILE.appNbUnderReview],
      submittedAt: "2026-09-15T11:00:00Z",
    },
  ),
  application(
    AID_APPLICATION.axApprovedEnded,
    AID_PROGRAMME.axCategory,
    LEARNER.axVijay,
    "approved",
    {
      statement: "Requesting access track grant for the foundation coaching batch.",
      documentFileIds: [AID_FILE.appAxEnded],
      submittedAt: "2026-09-03T08:00:00Z",
      decidedBy: STAFF.axKarthik,
      decidedAt: "2026-09-11T10:00:00Z",
      decisionNote: "Confirmed eligibility for batch access track grant.",
    },
  ),
  application(AID_APPLICATION.axRejected, AID_PROGRAMME.axCategory, LEARNER.axDivya, "rejected", {
    statement: "Applying for access track grant for the current coaching batch.",
    documentFileIds: [AID_FILE.appAxRejected],
    submittedAt: "2026-09-08T09:00:00Z",
    decidedBy: STAFF.axKarthik,
    decidedAt: "2026-09-16T12:00:00Z",
    decisionNote: "Programme allocation for the current batch is complete.",
  }),
  application(
    AID_APPLICATION.hmApprovedActive,
    AID_PROGRAMME.hmOther,
    LEARNER.hmEthan,
    "approved",
    {
      statement: "Applying for the annual instrument practice stipend.",
      documentFileIds: [AID_FILE.appHmActive],
      submittedAt: "2026-09-04T06:00:00Z",
      decidedBy: STAFF.hmWeiLing,
      decidedAt: "2026-09-12T08:30:00Z",
      decisionNote: "Approved for instrument practice stipend.",
    },
  ),
  application(AID_APPLICATION.hmWithdrawn, AID_PROGRAMME.hmOther, LEARNER.hmChloe, "withdrawn", {
    statement: "Application withdrawn after schedule change.",
    submittedAt: "2026-09-07T07:00:00Z",
  }),
];

function meansTest(
  id: string,
  applicationId: string,
  household: readonly [number, number, number, AidMeansTest["incomeBand"]],
  evidenceFileId: string,
  assessedBy: string,
  assessedAt: string,
): AidMeansTest {
  const app = AID_APPLICATIONS.find((item) => item.id === applicationId);
  if (!app) throw new Error(`Missing aid application ${applicationId}`);
  const [householdSize, dependants, annualHouseholdIncome, incomeBand] = household;
  return {
    id,
    tenantId: app.tenantId,
    applicationId,
    currency: institutionFor(app.tenantId).locale.currency,
    householdSize,
    annualHouseholdIncome,
    dependants,
    incomeBand,
    evidenceFileIds: [evidenceFileId],
    assessedByStaffProfileId: staffProfileId(assessedBy),
    assessedAt,
    ...stamps,
  };
}

export const AID_MEANS_TESTS: readonly AidMeansTest[] = [
  meansTest(
    AID_MEANS_TEST.lsKavya,
    AID_APPLICATION.lsApproved,
    [4, 2, 24_000_000, "low"],
    AID_FILE.mtLsKavya,
    STAFF.lsPriya,
    "2026-09-08T10:00:00Z",
  ),
  meansTest(
    AID_MEANS_TEST.rvMia,
    AID_APPLICATION.rvApprovedOffered,
    [4, 2, 2_800_000, "lower_middle"],
    AID_FILE.mtRvMia,
    STAFF.rvTom,
    "2026-09-14T11:00:00Z",
  ),
  meansTest(
    AID_MEANS_TEST.nbSofia,
    AID_APPLICATION.nbApprovedDeclined,
    [3, 1, 6_500_000, "middle"],
    AID_FILE.mtNbSofia,
    STAFF.nbElena,
    "2026-09-09T15:00:00Z",
  ),
  meansTest(
    AID_MEANS_TEST.axVijay,
    AID_APPLICATION.axApprovedEnded,
    [5, 2, 48_000_000, "lower_middle"],
    AID_FILE.mtAxVijay,
    STAFF.axMeena,
    "2026-09-07T09:30:00Z",
  ),
  meansTest(
    AID_MEANS_TEST.hmEthan,
    AID_APPLICATION.hmApprovedActive,
    [3, 1, 9_600_000, "upper"],
    AID_FILE.mtHmEthan,
    STAFF.hmDaniel,
    "2026-09-08T07:30:00Z",
  ),
];
