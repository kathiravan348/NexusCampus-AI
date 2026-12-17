import type { BehaviourIncident, BehaviourPoint } from "@nexus/contracts";
import { TENANT } from "./ids";
import { LEARNER } from "./ids-stage3";
import {
  BEHAVIOUR_INCIDENT as BI,
  BEHAVIOUR_POINT as BP,
  SAFEGUARDING_CASE,
} from "./ids-stage6-wellbeing";
import { GATE_STAFF as S } from "./visitors-gate";

/**
 * M62 behaviour points and behaviour incidents (NEX-539, D192 rule 2). Points are append-only: a correction is an
 * opposite entry, never an edit. Narratives are short, fictional and non-graphic; they stay in M62 files only.
 * Counselling, safeguarding and risk signals: `-2`.
 */

const { littleSteps: LS, riverside: RV, northbridge: NB, apex: AX, harmony: HM } = TENANT;

const clientId = (n: number) => `9d3b${String(n).padStart(4, "0")}-6e4f-4a5b-9c6d-3f4a5b6c7d8e`;

type PointInput = Pick<
  BehaviourPoint,
  "id" | "tenantId" | "learnerId" | "kind" | "category" | "points" | "awardedAt"
> &
  Partial<BehaviourPoint> & { n: number; by: string; device?: boolean };

function point({ n, by, device = false, ...input }: PointInput): BehaviourPoint {
  return {
    awardedByStaffProfileId: by,
    note: null,
    clientId: clientId(n),
    deviceId: device ? `dev-class-${input.tenantId}` : null,
    ...input,
  };
}

export const BEHAVIOUR_POINTS: readonly BehaviourPoint[] = [
  point({
    id: BP.lsAnayaHelpful,
    tenantId: LS,
    learnerId: LEARNER.lsAnaya,
    kind: "positive",
    category: "Helping others",
    points: 2,
    awardedAt: "2026-12-01T05:30:00Z",
    note: "Helped a friend tidy the reading corner",
    n: 1,
    by: S.ls,
    device: true,
  }),
  point({
    id: BP.lsRohanSnatching,
    tenantId: LS,
    learnerId: LEARNER.lsRohan,
    kind: "negative",
    category: "Sharing",
    points: -1,
    awardedAt: "2026-12-02T06:00:00Z",
    n: 2,
    by: S.ls,
  }),
  point({
    id: BP.rvEllaTeamwork,
    tenantId: RV,
    learnerId: LEARNER.rvElla,
    kind: "positive",
    category: "Teamwork",
    points: 3,
    awardedAt: "2026-12-04T08:15:00Z",
    note: "Led her group in the science fair set-up",
    n: 3,
    by: S.rv,
    device: true,
  }),
  point({
    id: BP.rvLeoLate,
    tenantId: RV,
    learnerId: LEARNER.rvLeo,
    kind: "negative",
    category: "Punctuality",
    points: -2,
    awardedAt: "2026-12-07T03:20:00Z",
    note: "Late to registration",
    n: 4,
    by: S.rv,
  }),
  point({
    id: BP.rvLeoLateCorrected,
    tenantId: RV,
    learnerId: LEARNER.rvLeo,
    kind: "positive",
    category: "Correction",
    points: 2,
    awardedAt: "2026-12-07T09:00:00Z",
    note: "Reverses the punctuality entry: the bus was delayed",
    n: 5,
    by: S.rvLead,
  }),
  point({
    id: BP.nbAidenKindness,
    tenantId: NB,
    learnerId: LEARNER.nbAiden,
    kind: "positive",
    category: "Kindness",
    points: 2,
    awardedAt: "2026-12-03T13:00:00Z",
    n: 6,
    by: S.nb,
  }),
  point({
    id: BP.nbNoraDisruption,
    tenantId: NB,
    learnerId: LEARNER.nbNora,
    kind: "negative",
    category: "Classroom conduct",
    points: -3,
    awardedAt: "2026-12-05T14:10:00Z",
    note: "Repeated talking during the test",
    n: 7,
    by: S.nb,
    device: true,
  }),
  point({
    id: BP.axArunProject,
    tenantId: AX,
    learnerId: LEARNER.axArun,
    kind: "positive",
    category: "Effort",
    points: 5,
    awardedAt: "2026-12-02T09:45:00Z",
    note: "Finished the robotics project ahead of time",
    n: 8,
    by: S.ax,
  }),
  point({
    id: BP.axNilaPhone,
    tenantId: AX,
    learnerId: LEARNER.axNila,
    kind: "negative",
    category: "Phone use",
    points: -1,
    awardedAt: "2026-12-09T07:30:00Z",
    n: 9,
    by: S.ax,
  }),
  point({
    id: BP.hmMarcusLeadership,
    tenantId: HM,
    learnerId: LEARNER.hmMarcus,
    kind: "positive",
    category: "Leadership",
    points: 4,
    awardedAt: "2026-12-08T15:00:00Z",
    note: "Ran the debate club meeting",
    n: 10,
    by: S.hm,
  }),
  point({
    id: BP.hmRachelLate,
    tenantId: HM,
    learnerId: LEARNER.hmRachel,
    kind: "negative",
    category: "Punctuality",
    points: -2,
    awardedAt: "2026-12-01T14:05:00Z",
    n: 11,
    by: S.hm,
    device: true,
  }),
  point({
    id: BP.hmRachelHomework,
    tenantId: HM,
    learnerId: LEARNER.hmRachel,
    kind: "negative",
    category: "Homework",
    points: -1,
    awardedAt: "2026-12-10T14:30:00Z",
    note: "Two assignments missing",
    n: 12,
    by: S.hm,
  }),
];

type IncidentInput = Pick<
  BehaviourIncident,
  "id" | "tenantId" | "learnerIds" | "occurredAt" | "place" | "severity" | "narrative"
> &
  Partial<BehaviourIncident> & { by: string; recordedAt?: string };

function incident({ by, recordedAt, ...input }: IncidentInput): BehaviourIncident {
  const at = recordedAt ?? input.occurredAt;
  return {
    actionTaken: null,
    guardianNotifiedAt: null,
    escalatedCaseId: null,
    reportedByStaffProfileId: by,
    createdAt: at,
    updatedAt: at,
    ...input,
  };
}

export const BEHAVIOUR_INCIDENTS: readonly BehaviourIncident[] = [
  incident({
    id: BI.lsRohanPush,
    tenantId: LS,
    learnerIds: [LEARNER.lsRohan],
    occurredAt: "2026-12-02T06:10:00Z",
    place: "Outdoor play area",
    severity: "low",
    narrative: "Pushed a classmate while queueing for the slide; no one was hurt.",
    actionTaken: "Talked about taking turns",
    by: S.ls,
  }),
  incident({
    id: BI.rvEllaLeoArgument,
    tenantId: RV,
    learnerIds: [LEARNER.rvElla, LEARNER.rvLeo],
    occurredAt: "2026-12-09T07:40:00Z",
    place: "Lunch hall",
    severity: "medium",
    narrative: "Loud argument over a seat that became shoving; separated by the duty teacher.",
    actionTaken: "Restorative conversation with both learners",
    guardianNotifiedAt: "2026-12-09T10:00:00Z",
    by: S.rv,
  }),
  incident({
    id: BI.nbNoraOnline,
    tenantId: NB,
    learnerIds: [LEARNER.nbNora],
    occurredAt: "2026-12-10T16:00:00Z",
    place: "Class group chat",
    severity: "high",
    narrative: "Unkind messages about another learner were shared in the class chat.",
    actionTaken: "Messages removed; passed to the safeguarding lead",
    guardianNotifiedAt: "2026-12-11T09:00:00Z",
    escalatedCaseId: SAFEGUARDING_CASE.nbNoraOnline,
    by: S.nb,
    recordedAt: "2026-12-11T08:30:00Z",
  }),
];
