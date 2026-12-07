import type {
  AppraisalAiSuggestion,
  AppraisalReview,
  AppraisalReviewStatus,
  PdCourse,
  PdCourseMode,
  StaffCertification,
} from "@nexus/contracts";
import { STAFF_EMPLOYMENTS } from "./hr";
import { TENANT } from "./ids";
import { APPRAISAL_IDS as A } from "./ids-stage5-growth";
import { STAFF_EMPLOYMENT as E } from "./ids-stage5-people";
import { CREATED_AT, UPDATED_AT } from "./tenants";

const stamps = { createdAt: CREATED_AT, updatedAt: UPDATED_AT } as const;
const { littleSteps: LS, riverside: RV, northbridge: NB, apex: AX, harmony: HM } = TENANT;

function profileOf(employmentId: string): string {
  const row = STAFF_EMPLOYMENTS.find((emp) => emp.id === employmentId);
  if (!row) throw new Error(`Missing staff employment ${employmentId}`);
  return row.staffProfileId;
}

const P = {
  lsPriya: profileOf(E.lsPriya),
  rvHelen: profileOf(E.rvHelen),
  rvTom: profileOf(E.rvTom),
  nbRobert: profileOf(E.nbRobert),
  nbElena: profileOf(E.nbElena),
  axKarthik: profileOf(E.axKarthik),
  axMeena: profileOf(E.axMeena),
  hmWeiLing: profileOf(E.hmWeiLing),
  hmDaniel: profileOf(E.hmDaniel),
};

interface ReviewExtras {
  self?: string;
  mgr?: string;
  rating?: number;
  done?: string;
  signed?: string;
}

const review = (
  tenantId: keyof typeof A,
  staffEmploymentId: string,
  reviewerStaffProfileId: string,
  status: AppraisalReviewStatus,
  x: ReviewExtras = {},
): AppraisalReview => ({
  id: A[tenantId].review,
  tenantId,
  appraisalCycleId: A[tenantId].cycle,
  staffEmploymentId,
  reviewerStaffProfileId,
  selfComments: x.self ?? null,
  managerComments: x.mgr ?? null,
  overallRating: x.rating ?? null,
  status,
  completedAt: x.done ?? null,
  signedOffAt: x.signed ?? null,
  ...stamps,
});

export const APPRAISAL_REVIEWS: readonly AppraisalReview[] = [
  review(LS, E.lsArjun, P.lsPriya, "self_review", {
    self: "Focused on daily group routines and classroom transitions.",
  }),
  review(RV, E.rvTom, P.rvHelen, "manager_review", {
    self: "Introduced weekly formative checks and refreshed Year 10 lab worksheets.",
    mgr: "Consistent lesson preparation and steady progress on formative checks.",
  }),
  review(NB, E.nbElena, P.nbRobert, "completed", {
    self: "Updated lab exercises and expanded weekly office-hour templates.",
    mgr: "Strong course organisation and reliable lab material updates.",
    rating: 4,
    done: "2026-11-12T15:00:00Z",
  }),
  review(AX, E.axMeena, P.axKarthik, "not_started"),
  review(HM, E.hmDaniel, P.hmWeiLing, "signed_off", {
    self: "Expanded beginner sight-reading drills and group warm-up sequences.",
    mgr: "Steady studio delivery and clear feedback routines throughout the year.",
    rating: 4,
    done: "2026-11-05T09:00:00Z",
    signed: "2026-11-08T10:30:00Z",
  }),
];

const pdCourse = (
  tenantId: keyof typeof A,
  title: string,
  mode: PdCourseMode,
  hours: number,
  dates: readonly [string, string],
): PdCourse => ({
  id: A[tenantId].pdCourse,
  tenantId,
  title,
  provider: "demo",
  mode,
  hours,
  startsOn: dates[0],
  endsOn: dates[1],
  ...stamps,
});

export const PD_COURSES: readonly PdCourse[] = [
  pdCourse(LS, "Early Childhood Play Facilitation", "in_person", 12, ["2026-10-15", "2026-10-16"]),
  pdCourse(RV, "Formative Assessment in Secondary Classrooms", "blended", 16, [
    "2026-10-20",
    "2026-11-06",
  ]),
  pdCourse(NB, "Inclusive Higher-Ed Lab Pedagogy", "online", 10, ["2026-10-19", "2026-10-30"]),
  pdCourse(AX, "Structured Problem-Solving Coaching", "online", 8, ["2026-11-02", "2026-11-09"]),
  pdCourse(HM, "Group Ear-Training Methods", "in_person", 6, ["2026-09-14", "2026-09-15"]),
];

const cert = (
  tenantId: keyof typeof A,
  staffProfileId: string,
  info: readonly [string, string],
  dates: readonly [string, string | null],
  pdCourseId: string | null,
): StaffCertification => ({
  id: A[tenantId].certification,
  tenantId,
  staffProfileId,
  name: info[0],
  issuer: info[1],
  issuedOn: dates[0],
  expiresOn: dates[1],
  pdCourseId,
  certificateFileId: A[tenantId].certFile,
  ...stamps,
});

export const STAFF_CERTIFICATIONS: readonly StaffCertification[] = [
  cert(
    LS,
    P.lsPriya,
    ["Early Years First Aid Certificate", "Demo Safety Council"],
    ["2026-06-10", "2027-03-20"],
    null,
  ),
  cert(
    RV,
    P.rvTom,
    ["Secondary Formative Assessment Certificate", "Demo Teaching Institute"],
    ["2026-11-10", null],
    A[RV].pdCourse,
  ),
  cert(
    NB,
    P.nbElena,
    ["Higher-Ed Lab Pedagogy Certificate", "Demo Academic Network"],
    ["2026-11-05", "2027-05-01"],
    A[NB].pdCourse,
  ),
  cert(
    AX,
    P.axMeena,
    ["STEM Coaching Credential", "Demo Coaching Board"],
    ["2026-11-12", "2027-06-15"],
    A[AX].pdCourse,
  ),
  cert(
    HM,
    P.hmDaniel,
    ["Studio Safety Renewal Certificate", "Demo Arts Council"],
    ["2026-01-20", "2026-07-31"],
    null,
  ),
];

export const APPRAISAL_AI_SUGGESTIONS: readonly AppraisalAiSuggestion[] = [
  {
    id: A[LS].aiSuggestion,
    tenantId: LS,
    kind: "observation_summary",
    observationId: A[LS].observation,
    appraisalReviewId: null,
    aiGenerated: true,
    text: "Draft summary of classroom pacing and instruction clarity based on recorded criteria.",
    suggestedPdCourseIds: [],
    reasons: ["Observation recorded two classroom-practice rubric criteria for this session."],
    createdAt: CREATED_AT,
    decision: "pending",
    decidedByStaffProfileId: null,
    decidedAt: null,
  },
  {
    id: A[RV].aiSuggestion,
    tenantId: RV,
    kind: "observation_summary",
    observationId: A[RV].observation,
    appraisalReviewId: null,
    aiGenerated: true,
    text: "Draft summary noting structured questioning and lab safety check-in criteria.",
    suggestedPdCourseIds: [],
    reasons: ["Summarised from the two rubric criteria recorded on the observation."],
    createdAt: CREATED_AT,
    decision: "accepted",
    decidedByStaffProfileId: P.rvHelen,
    decidedAt: "2026-10-08T09:00:00Z",
  },
  {
    id: A[NB].aiSuggestion,
    tenantId: NB,
    kind: "pd_suggestion",
    observationId: null,
    appraisalReviewId: A[NB].review,
    aiGenerated: true,
    text: "Suggested course aligned with higher-education lab material design.",
    suggestedPdCourseIds: [A[NB].pdCourse],
    reasons: ["Course topic aligns with the lab-guide goal linked to this cycle."],
    createdAt: CREATED_AT,
    decision: "edited",
    decidedByStaffProfileId: P.nbRobert,
    decidedAt: "2026-11-13T10:00:00Z",
  },
  {
    id: A[AX].aiSuggestion,
    tenantId: AX,
    kind: "pd_suggestion",
    observationId: null,
    appraisalReviewId: A[AX].review,
    aiGenerated: true,
    text: "Suggested short online module on structured problem-solving walkthroughs.",
    suggestedPdCourseIds: [A[AX].pdCourse],
    reasons: ["Course format fits the upcoming batch schedule and subject focus."],
    createdAt: CREATED_AT,
    decision: "rejected",
    decidedByStaffProfileId: P.axKarthik,
    decidedAt: "2026-10-12T08:00:00Z",
  },
  {
    id: A[HM].aiSuggestion,
    tenantId: HM,
    kind: "observation_summary",
    observationId: A[HM].observation,
    appraisalReviewId: null,
    aiGenerated: true,
    text: "Draft summary highlighting demonstration clarity and group warm-up pacing.",
    suggestedPdCourseIds: [],
    reasons: ["Built from the two studio-practice criteria in the observation record."],
    createdAt: CREATED_AT,
    decision: "accepted",
    decidedByStaffProfileId: P.hmWeiLing,
    decidedAt: "2026-10-07T04:00:00Z",
  },
];
