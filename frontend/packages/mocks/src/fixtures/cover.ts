import type {
  CoverAssignment,
  CoverAssignmentSource,
  CoverAssignmentStatus,
  CoverFairnessRule,
  CoverLoad,
  CoverPeriod,
  CoverProposal,
  CoverRequest,
  CoverRequestStatus,
} from "@nexus/contracts";
import { SUBJECT_OFFERINGS } from "./academics";
import { STAFF_EMPLOYMENTS } from "./hr";
import { INSTITUTION as I, TENANT } from "./ids";
import { CLASS_GROUP as CG, timetableSlotId } from "./ids-stage3";
import { COVER_IDS as K } from "./ids-stage5-growth";
import { STAGE5_PAY_IDS } from "./ids-stage5-pay";
import { STAFF_EMPLOYMENT as E } from "./ids-stage5-people";
import { TIMETABLE_SLOTS } from "./ops-timetable";
import { CREATED_AT, UPDATED_AT } from "./tenants";

const stamps = { createdAt: CREATED_AT, updatedAt: UPDATED_AT } as const;
const { riverside: RV, northbridge: NB } = TENANT;
const ORG = { [RV]: I.riversideSchool, [NB]: I.northbridge } as const;
type CoverTenant = keyof typeof ORG;

function profileOf(employmentId: string): string {
  const row = STAFF_EMPLOYMENTS.find((emp) => emp.id === employmentId);
  if (!row) throw new Error(`Missing staff employment ${employmentId}`);
  return row.staffProfileId;
}

function periodFor(classGroupId: string, slotNumber: number): CoverPeriod {
  const slotId = timetableSlotId(classGroupId, slotNumber);
  const slot = TIMETABLE_SLOTS.find((item) => item.id === slotId);
  if (!slot) throw new Error(`Missing timetable slot ${slotId}`);
  const offering = SUBJECT_OFFERINGS.find((item) => item.id === slot.subjectOfferingId);
  if (!offering) throw new Error(`Missing subject offering ${slot.subjectOfferingId}`);
  return {
    timetableSlotId: slot.id,
    classGroupId: offering.classGroupId,
    subjectId: offering.subjectId,
    startsAt: slot.start,
    endsAt: slot.end,
  };
}

const P = {
  rvHelen: profileOf(E.rvHelen),
  rvTom: profileOf(E.rvTom),
  rvAmira: profileOf(E.rvAmira),
  nbRobert: profileOf(E.nbRobert),
  nbElena: profileOf(E.nbElena),
  nbMarcus: profileOf(E.nbMarcus),
};

const RV_Y9_WED = periodFor(CG.rvNorthYearNine, 3);
const RV_Y10_WED = periodFor(CG.rvNorthYearTen, 3);
const RV_Y5_MON = periodFor(CG.rvSouthYearFive, 1);
const RV_Y7_MON = periodFor(CG.rvSouthYearSeven, 1);
const NB_Y1_TUE = periodFor(CG.nbFirstYear, 2);
const NB_Y1_MON = periodFor(CG.nbFirstYear, 1);
const NB_Y2_TUE = periodFor(CG.nbSecondYear, 2);

const req = (
  id: string,
  tenantId: CoverTenant,
  absentStaffProfileId: string,
  date: string,
  periods: CoverPeriod[],
  status: CoverRequestStatus,
  staffLeaveRequestId: string | null = null,
): CoverRequest => ({
  id,
  tenantId,
  institutionId: ORG[tenantId],
  absentStaffProfileId,
  staffLeaveRequestId,
  date,
  periods,
  status,
  ...stamps,
});

/** M51 cover requests (K12 and HE tenants only). */
export const COVER_REQUESTS: readonly CoverRequest[] = [
  req(
    K[RV].reqCovered,
    RV,
    P.rvTom,
    "2026-10-14",
    [RV_Y9_WED, RV_Y10_WED],
    "covered",
    STAGE5_PAY_IDS[RV].leaveRequest,
  ),
  req(
    K[RV].reqPartlyCovered,
    RV,
    P.rvAmira,
    "2026-10-19",
    [RV_Y5_MON, RV_Y7_MON],
    "partly_covered",
  ),
  req(K[NB].reqCovered, NB, P.nbElena, "2026-10-13", [NB_Y1_TUE], "covered"),
  req(K[NB].reqOpen, NB, P.nbElena, "2026-10-19", [NB_Y1_MON], "open"),
  req(K[NB].reqCancelled, NB, P.nbMarcus, "2026-10-13", [NB_Y2_TUE], "cancelled"),
];

export const COVER_PROPOSALS: readonly CoverProposal[] = [
  {
    id: K[RV].propAccepted,
    tenantId: RV,
    coverRequestId: K[RV].reqCovered,
    timetableSlotId: RV_Y9_WED.timetableSlotId,
    proposedStaffProfileId: P.rvAmira,
    aiGenerated: true,
    rank: 1,
    reasons: [
      { code: "same_subject", detail: "Teaches English across the school programme." },
      { code: "low_cover_load", detail: "No cover periods assigned earlier this week." },
    ],
    createdAt: CREATED_AT,
    decision: "accepted",
    chosenStaffProfileId: null,
    decidedByStaffProfileId: P.rvHelen,
    decidedAt: "2026-10-14T07:30:00Z",
  },
  {
    id: K[RV].propPending,
    tenantId: RV,
    coverRequestId: K[RV].reqPartlyCovered,
    timetableSlotId: RV_Y7_MON.timetableSlotId,
    proposedStaffProfileId: P.rvTom,
    aiGenerated: true,
    rank: 1,
    reasons: [
      { code: "same_subject", detail: "Teaches Science in the upper school timetable." },
      { code: "free_period", detail: "No conflicting slot during the scheduled period." },
    ],
    createdAt: CREATED_AT,
    decision: "pending",
    chosenStaffProfileId: null,
    decidedByStaffProfileId: null,
    decidedAt: null,
  },
  {
    id: K[NB].propOverridden,
    tenantId: NB,
    coverRequestId: K[NB].reqCovered,
    timetableSlotId: NB_Y1_TUE.timetableSlotId,
    proposedStaffProfileId: P.nbRobert,
    aiGenerated: true,
    rank: 1,
    reasons: [
      { code: "same_campus", detail: "Based on Northbridge Main Campus for this period." },
      { code: "free_period", detail: "Available during the Tuesday morning slot." },
    ],
    createdAt: CREATED_AT,
    decision: "overridden",
    chosenStaffProfileId: P.nbMarcus,
    decidedByStaffProfileId: P.nbRobert,
    decidedAt: "2026-10-13T12:15:00Z",
  },
  {
    id: K[NB].propPending,
    tenantId: NB,
    coverRequestId: K[NB].reqOpen,
    timetableSlotId: NB_Y1_MON.timetableSlotId,
    proposedStaffProfileId: P.nbMarcus,
    aiGenerated: true,
    rank: 1,
    reasons: [
      { code: "knows_class", detail: "Teaches the same computing degree programme." },
      { code: "same_campus", detail: "Scheduled on Northbridge Main Campus on Mondays." },
      { code: "low_cover_load", detail: "No cover periods assigned yet this week." },
    ],
    createdAt: CREATED_AT,
    decision: "pending",
    chosenStaffProfileId: null,
    decidedByStaffProfileId: null,
    decidedAt: null,
  },
];

const assign = (
  id: string,
  tenantId: CoverTenant,
  target: readonly [string, string],
  who: readonly [string, string],
  origin: readonly [CoverAssignmentSource, string | null],
  status: CoverAssignmentStatus,
  notifiedAt: string | null,
): CoverAssignment => ({
  id,
  tenantId,
  coverRequestId: target[0],
  timetableSlotId: target[1],
  coverStaffProfileId: who[0],
  assignedByStaffProfileId: who[1],
  source: origin[0],
  coverProposalId: origin[1],
  status,
  notifiedAt,
  ...stamps,
});

export const COVER_ASSIGNMENTS: readonly CoverAssignment[] = [
  assign(
    K[RV].assignDoneProposal,
    RV,
    [K[RV].reqCovered, RV_Y9_WED.timetableSlotId],
    [P.rvAmira, P.rvHelen],
    ["proposal", K[RV].propAccepted],
    "done",
    "2026-10-14T07:35:00Z",
  ),
  assign(
    K[RV].assignDoneManual,
    RV,
    [K[RV].reqCovered, RV_Y10_WED.timetableSlotId],
    [P.rvAmira, P.rvHelen],
    ["manual", null],
    "done",
    "2026-10-14T07:40:00Z",
  ),
  assign(
    K[RV].assignAssigned,
    RV,
    [K[RV].reqPartlyCovered, RV_Y5_MON.timetableSlotId],
    [P.rvTom, P.rvHelen],
    ["manual", null],
    "assigned",
    "2026-10-19T07:45:00Z",
  ),
  assign(
    K[RV].assignMissed,
    RV,
    [K[RV].reqPartlyCovered, RV_Y7_MON.timetableSlotId],
    [P.rvTom, P.rvHelen],
    ["manual", null],
    "missed",
    "2026-10-19T08:00:00Z",
  ),
  assign(
    K[NB].assignDoneProposal,
    NB,
    [K[NB].reqCovered, NB_Y1_TUE.timetableSlotId],
    [P.nbMarcus, P.nbRobert],
    ["proposal", K[NB].propOverridden],
    "done",
    "2026-10-13T12:20:00Z",
  ),
  assign(
    K[NB].assignCancelled,
    NB,
    [K[NB].reqCancelled, NB_Y2_TUE.timetableSlotId],
    [P.nbElena, P.nbRobert],
    ["manual", null],
    "cancelled",
    null,
  ),
];

export const COVER_FAIRNESS_RULES: readonly CoverFairnessRule[] = [
  {
    id: K[RV].fairnessRule,
    tenantId: RV,
    institutionId: I.riversideSchool,
    maxCoversPerWeek: 4,
    maxCoversPerDay: 2,
    protectedFreePeriodsPerDay: 1,
    excludeStaffProfileIds: [P.rvHelen],
    active: true,
    effectiveFrom: "2026-09-01",
    ...stamps,
  },
  {
    id: K[NB].fairnessRule,
    tenantId: NB,
    institutionId: I.northbridge,
    maxCoversPerWeek: 3,
    maxCoversPerDay: 2,
    protectedFreePeriodsPerDay: 1,
    excludeStaffProfileIds: [P.nbRobert],
    active: true,
    effectiveFrom: "2026-08-24",
    ...stamps,
  },
];

/** Weekly cover loads reconciled against `done` + `assigned` cover assignments. */
export const COVER_LOADS: readonly CoverLoad[] = [
  { tenantId: RV, staffProfileId: P.rvAmira, weekStart: "2026-10-12", covers: 2, minutes: 100 },
  { tenantId: RV, staffProfileId: P.rvTom, weekStart: "2026-10-19", covers: 1, minutes: 50 },
  { tenantId: NB, staffProfileId: P.nbMarcus, weekStart: "2026-10-12", covers: 1, minutes: 50 },
];
