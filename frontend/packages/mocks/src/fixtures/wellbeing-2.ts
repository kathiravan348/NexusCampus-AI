import type {
  CounsellingSession,
  RiskSignal,
  SafeguardingCase,
  SafeguardingChronologyEntry,
} from "@nexus/contracts";
import { TENANT } from "./ids";
import { LEARNER } from "./ids-stage3";
import {
  COUNSELLING_SESSION as CS,
  RISK_SIGNAL as RS,
  SAFEGUARDING_CASE as SG,
  SAFEGUARDING_ENTRY as SE,
} from "./ids-stage6-wellbeing";
import { GATE_STAFF as S } from "./visitors-gate";

/**
 * M62 counselling sessions, safeguarding cases with their append-only chronology, and AI risk signals (NEX-539,
 * D192 rule 2, D199). Text is short, fictional and non-graphic. Risk signals exist only for Harmony, the one demo
 * tenant that switched them on; their reasons use attendance, behaviour points and incident counts only.
 */

const { littleSteps: LS, riverside: RV, northbridge: NB, apex: AX, harmony: HM } = TENANT;

type SessionInput = Pick<
  CounsellingSession,
  "id" | "tenantId" | "learnerId" | "startsAt" | "durationMinutes" | "mode"
> &
  Partial<CounsellingSession> & { by: string };

function session({ by, ...input }: SessionInput): CounsellingSession {
  return {
    counsellorStaffProfileId: by,
    notes: null,
    followUpOn: null,
    createdAt: input.startsAt,
    updatedAt: input.startsAt,
    ...input,
  };
}

export const COUNSELLING_SESSIONS: readonly CounsellingSession[] = [
  session({
    id: CS.rvMiaInPerson,
    tenantId: RV,
    learnerId: LEARNER.rvMia,
    startsAt: "2026-12-02T09:00:00Z",
    durationMinutes: 30,
    mode: "in_person",
    notes: "Worried about the coming exams; agreed a weekly revision plan.",
    followUpOn: "2026-12-16",
    by: S.rvLead,
  }),
  session({
    id: CS.axNilaOnline,
    tenantId: AX,
    learnerId: LEARNER.axNila,
    startsAt: "2026-12-08T11:00:00Z",
    durationMinutes: 45,
    mode: "online",
    notes: "Settling into the hostel; feels homesick at weekends. Suggested the Sunday club.",
    by: S.ax,
  }),
  session({
    id: CS.hmRachelPhone,
    tenantId: HM,
    learnerId: LEARNER.hmRachel,
    startsAt: "2026-12-11T15:30:00Z",
    durationMinutes: 20,
    mode: "phone",
    followUpOn: "2026-12-18",
    by: S.hm,
  }),
];

type CaseInput = Pick<
  SafeguardingCase,
  "id" | "tenantId" | "learnerId" | "category" | "level" | "status" | "openedAt"
> &
  Partial<SafeguardingCase> & { by: string };

function safeguardingCase({ by, ...input }: CaseInput): SafeguardingCase {
  return {
    leadStaffProfileId: by,
    closedAt: null,
    externalReferenceLast4: null,
    createdAt: input.openedAt,
    updatedAt: input.closedAt ?? input.openedAt,
    ...input,
  };
}

export const SAFEGUARDING_CASES: readonly SafeguardingCase[] = [
  safeguardingCase({
    id: SG.lsIshaanConcern,
    tenantId: LS,
    learnerId: LEARNER.lsIshaan,
    category: "neglect",
    level: "concern",
    status: "monitoring",
    openedAt: "2026-11-20T05:00:00Z",
    updatedAt: "2026-11-27T08:00:00Z",
    by: S.ls,
  }),
  safeguardingCase({
    id: SG.nbNoraOnline,
    tenantId: NB,
    learnerId: LEARNER.nbNora,
    category: "online",
    level: "referral",
    status: "open",
    openedAt: "2026-12-11T09:30:00Z",
    updatedAt: "2026-12-14T10:00:00Z",
    externalReferenceLast4: "K7Q2",
    by: S.nb,
  }),
  safeguardingCase({
    id: SG.hmMarcusEarlyHelp,
    tenantId: HM,
    learnerId: LEARNER.hmMarcus,
    category: "emotional",
    level: "early_help",
    status: "closed",
    openedAt: "2026-10-05T10:00:00Z",
    closedAt: "2026-11-30T12:00:00Z",
    by: S.hm,
  }),
];

type EntryInput = Pick<
  SafeguardingChronologyEntry,
  "id" | "tenantId" | "caseId" | "at" | "kind" | "text"
> & {
  by: string;
};

const entry = ({ by, ...input }: EntryInput): SafeguardingChronologyEntry => ({
  authorStaffProfileId: by,
  ...input,
});

export const SAFEGUARDING_CHRONOLOGY: readonly SafeguardingChronologyEntry[] = [
  entry({
    id: SE.lsIshaanConcern,
    tenantId: LS,
    caseId: SG.lsIshaanConcern,
    at: "2026-11-20T05:00:00Z",
    kind: "concern",
    text: "Arrived without a packed lunch on three days this week and seemed tired.",
    by: S.ls,
  }),
  entry({
    id: SE.lsIshaanMeeting,
    tenantId: LS,
    caseId: SG.lsIshaanConcern,
    at: "2026-11-27T08:00:00Z",
    kind: "meeting",
    text: "Met the guardian, who is working night shifts; agreed breakfast club for a month.",
    by: S.ls,
  }),
  entry({
    id: SE.nbNoraConcern,
    tenantId: NB,
    caseId: SG.nbNoraOnline,
    at: "2026-12-11T09:30:00Z",
    kind: "concern",
    text: "Escalated from the class chat incident; learner says older users message her.",
    by: S.nb,
  }),
  entry({
    id: SE.nbNoraAction,
    tenantId: NB,
    caseId: SG.nbNoraOnline,
    at: "2026-12-11T13:00:00Z",
    kind: "action",
    text: "Guardian informed; online safety settings reviewed together with the learner.",
    by: S.nb,
  }),
  entry({
    id: SE.nbNoraReferral,
    tenantId: NB,
    caseId: SG.nbNoraOnline,
    at: "2026-12-14T10:00:00Z",
    kind: "referral",
    text: "Referred to the local child protection team.",
    by: S.nb,
  }),
  entry({
    id: SE.hmMarcusConcern,
    tenantId: HM,
    caseId: SG.hmMarcusEarlyHelp,
    at: "2026-10-05T10:00:00Z",
    kind: "concern",
    text: "Withdrawn in class since a family bereavement.",
    by: S.hm,
  }),
  entry({
    id: SE.hmMarcusAction,
    tenantId: HM,
    caseId: SG.hmMarcusEarlyHelp,
    at: "2026-10-12T10:00:00Z",
    kind: "action",
    text: "Weekly check-ins with his tutor arranged.",
    by: S.hm,
  }),
  entry({
    id: SE.hmMarcusOutcome,
    tenantId: HM,
    caseId: SG.hmMarcusEarlyHelp,
    at: "2026-11-30T12:00:00Z",
    kind: "outcome",
    text: "Settled and taking part again; case closed with the guardian's agreement.",
    by: S.hm,
  }),
];

type SignalInput = Pick<RiskSignal, "id" | "learnerId" | "level" | "reasons" | "createdAt"> &
  Partial<RiskSignal>;

const signal = (input: SignalInput): RiskSignal => ({
  tenantId: HM,
  aiGenerated: true,
  decision: "pending",
  decidedByStaffProfileId: null,
  decidedAt: null,
  ...input,
});

export const RISK_SIGNALS: readonly RiskSignal[] = [
  signal({
    id: RS.hmRachelPending,
    learnerId: LEARNER.hmRachel,
    level: "watch",
    reasons: [
      "Attendance fell from 96% to 84% over the last four weeks",
      "Two negative behaviour points in ten days",
    ],
    createdAt: "2026-12-12T02:00:00Z",
  }),
  signal({
    id: RS.hmMarcusActedOn,
    learnerId: LEARNER.hmMarcus,
    level: "elevated",
    reasons: ["Attendance below 80% for six weeks", "No positive behaviour points for a month"],
    createdAt: "2026-10-03T02:00:00Z",
    decision: "acted_on",
    decidedByStaffProfileId: S.hm,
    decidedAt: "2026-10-05T09:30:00Z",
  }),
  signal({
    id: RS.hmEthanDismissed,
    learnerId: LEARNER.hmEthan,
    level: "watch",
    reasons: ["Attendance dropped for two weeks"],
    createdAt: "2026-12-05T02:00:00Z",
    decision: "dismissed",
    decidedByStaffProfileId: S.hm,
    decidedAt: "2026-12-06T08:00:00Z",
  }),
];
