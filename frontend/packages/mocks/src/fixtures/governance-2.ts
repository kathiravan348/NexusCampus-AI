import type {
  GovernanceMinutes,
  GovernanceMinutesActionItem,
  GovernanceMinutesAiSummary,
  GovernanceMinutesAiSummaryDecision,
  GovernanceMinutesStatus,
  GovernanceResolution,
  GovernanceResolutionOutcome,
} from "@nexus/contracts";
import { GOVERNANCE_MEETINGS } from "./governance";
import { STAFF_EMPLOYMENTS } from "./hr";
import {
  GOVERNANCE_FILE as F,
  GOVERNANCE_MEETING as M,
  GOVERNANCE_MINUTES_AI_SUMMARY as S,
  GOVERNANCE_MINUTES_ID as MIN,
  GOVERNANCE_RESOLUTION as R,
} from "./ids-stage5-governance";
import { STAFF_EMPLOYMENT as E } from "./ids-stage5-people";
import { CREATED_AT, UPDATED_AT } from "./tenants";

const stamps = { createdAt: CREATED_AT, updatedAt: UPDATED_AT } as const;

function staffId(employmentId: string): string {
  const row = STAFF_EMPLOYMENTS.find((emp) => emp.id === employmentId);
  if (!row) throw new Error(`Missing staff employment ${employmentId}`);
  return row.staffProfileId;
}

function meetingRef(id: string) {
  const row = GOVERNANCE_MEETINGS.find((item) => item.id === id);
  if (!row) throw new Error(`Missing governance meeting ${id}`);
  return row;
}

function resolution(
  id: string,
  meetingId: string,
  agendaOrder: number,
  number: string,
  text: string,
  tally: readonly [number, number, number, GovernanceResolutionOutcome],
  recorderEmploymentId: string,
): GovernanceResolution {
  return {
    id,
    tenantId: meetingRef(meetingId).tenantId,
    meetingId,
    agendaOrder,
    number,
    text,
    votesFor: tally[0],
    votesAgainst: tally[1],
    abstentions: tally[2],
    outcome: tally[3],
    recordedByStaffProfileId: staffId(recorderEmploymentId),
    ...stamps,
  };
}

export const GOVERNANCE_RESOLUTIONS: readonly GovernanceResolution[] = [
  resolution(
    R.lsSafeguarding,
    M.lsTerm2Held,
    1,
    "LS-GB-2026/01",
    "Adopt version 2 of the Safeguarding and Early Years Protection Policy for 2026-27.",
    [2, 0, 0, "passed"],
    E.lsArjun,
  ),
  resolution(
    R.rvPolicy,
    M.rvAutumnHeld,
    2,
    "RV-GB-2026/01",
    "Approve version 2 of the Group Safeguarding Policy with annual acknowledgement.",
    [3, 0, 0, "passed"],
    E.rvTom,
  ),
  resolution(
    R.rvReserve,
    M.rvAutumnHeld,
    3,
    "RV-GB-2026/02",
    "Defer the spring term capital reserve allocation pending updated campus estimates.",
    [0, 0, 0, "deferred"],
    E.rvTom,
  ),
  resolution(
    R.nbIntegrity,
    M.nbFallHeld,
    1,
    "NB-SEN-2026/01",
    "Approve the Academic Integrity Policy for the 2026-27 academic year.",
    [3, 0, 0, "passed"],
    E.nbElena,
  ),
  resolution(
    R.nbTransfer,
    M.nbFallHeld,
    2,
    "NB-SEN-2026/02",
    "Reject the proposed reduction in minimum residence credits for visiting transfers.",
    [1, 2, 0, "rejected"],
    E.nbElena,
  ),
  resolution(
    R.axItData,
    M.axBlock1Held,
    1,
    "AX-AQC-2026/01",
    "Approve the IT and Assessment Data Handling Policy for Block 1 and Block 2 cohorts.",
    [2, 0, 0, "passed"],
    E.axMeena,
  ),
  resolution(
    R.hmSafety,
    M.hmMidYearHeld,
    1,
    "HM-GC-2026/01",
    "Approve version 2 of the Studio Health and Safety Policy effective June 2026.",
    [2, 0, 1, "passed"],
    E.hmDaniel,
  ),
];

function minutes(
  id: string,
  meetingId: string,
  version: number,
  fileId: string,
  status: GovernanceMinutesStatus,
  approved?: readonly [string, string],
): GovernanceMinutes {
  const approvedAt = approved?.[1] ?? null;
  return {
    id,
    tenantId: meetingRef(meetingId).tenantId,
    meetingId,
    version,
    fileId,
    status,
    approvedByStaffProfileId: approved ? staffId(approved[0]) : null,
    approvedAt,
    createdAt: CREATED_AT,
    updatedAt: approvedAt && approvedAt > UPDATED_AT ? approvedAt : UPDATED_AT,
  };
}

export const GOVERNANCE_MINUTES: readonly GovernanceMinutes[] = [
  minutes(MIN.lsTerm2V1, M.lsTerm2Held, 1, F.lsMin1, "approved", [
    E.lsPriya,
    "2026-10-18T08:00:00Z",
  ]),
  minutes(MIN.rvAutumnV1, M.rvAutumnHeld, 1, F.rvMin1, "approved", [
    E.rvHelen,
    "2026-10-12T10:00:00Z",
  ]),
  minutes(MIN.rvAutumnV2, M.rvAutumnHeld, 2, F.rvMin2, "draft"),
  minutes(MIN.nbFallV1, M.nbFallHeld, 1, F.nbMin1, "approved", [
    E.nbRobert,
    "2026-10-15T16:00:00Z",
  ]),
  minutes(MIN.axBlock1V1, M.axBlock1Held, 1, F.axMin1, "draft"),
  minutes(MIN.hmMidYearV1, M.hmMidYearHeld, 1, F.hmMin1, "approved", [
    E.hmWeiLing,
    "2026-06-22T04:00:00Z",
  ]),
];

function action(
  text: string,
  ownerEmploymentId: string | null,
  dueOn: string | null,
): GovernanceMinutesActionItem {
  return {
    text,
    ownerStaffProfileId: ownerEmploymentId ? staffId(ownerEmploymentId) : null,
    dueOn,
  };
}

function aiSummary(
  id: string,
  minutesId: string,
  summary: string,
  actionItems: readonly GovernanceMinutesActionItem[],
  createdAt: string,
  decision: GovernanceMinutesAiSummaryDecision,
  decided?: readonly [string, string],
): GovernanceMinutesAiSummary {
  const row = GOVERNANCE_MINUTES.find((item) => item.id === minutesId);
  if (!row) throw new Error(`Missing governance minutes ${minutesId}`);
  return {
    id,
    tenantId: row.tenantId,
    minutesId,
    aiGenerated: true,
    summary,
    actionItems: [...actionItems],
    createdAt,
    decision,
    decidedByStaffProfileId: decided ? staffId(decided[0]) : null,
    decidedAt: decided?.[1] ?? null,
  };
}

export const GOVERNANCE_MINUTES_AI_SUMMARIES: readonly GovernanceMinutesAiSummary[] = [
  aiSummary(
    S.lsTerm2,
    MIN.lsTerm2V1,
    "Agenda item 1 passed resolution LS-GB-2026/01 adopting version 2 of the Safeguarding and Early Years Protection Policy. Agenda item 2 noted the outdoor play equipment inspection plan.",
    [
      action(
        "Publish version 2 of the safeguarding policy for acknowledgement.",
        E.lsPriya,
        "2026-10-25",
      ),
    ],
    "2026-10-16T06:00:00Z",
    "accepted",
    [E.lsPriya, "2026-10-17T06:30:00Z"],
  ),
  aiSummary(
    S.rvAutumn,
    MIN.rvAutumnV1,
    "Agenda item 1 confirmed prior minutes. Agenda item 2 passed resolution RV-GB-2026/01 on the Group Safeguarding Policy. Agenda item 3 recorded resolution RV-GB-2026/02 deferring the capital reserve allocation.",
    [
      action(
        "Circulate updated campus estimates ahead of the next board meeting.",
        E.rvTom,
        "2026-11-15",
      ),
      action(
        "Track annual acknowledgement for the Group Safeguarding Policy.",
        E.rvAmira,
        "2026-11-20",
      ),
    ],
    "2026-10-09T10:00:00Z",
    "edited",
    [E.rvHelen, "2026-10-11T11:00:00Z"],
  ),
  aiSummary(
    S.nbFall,
    MIN.nbFallV1,
    "Agenda item 1 passed resolution NB-SEN-2026/01 approving the Academic Integrity Policy. Agenda item 2 recorded resolution NB-SEN-2026/02 rejecting the visiting transfer credit reduction.",
    [
      action(
        "Archive the rejected transfer credit proposal in senate records.",
        E.nbElena,
        "2026-11-01",
      ),
    ],
    "2026-10-13T15:00:00Z",
    "rejected",
    [E.nbRobert, "2026-10-14T16:00:00Z"],
  ),
  aiSummary(
    S.axBlock1,
    MIN.axBlock1V1,
    "Agenda item 1 passed resolution AX-AQC-2026/01 approving the IT and Assessment Data Handling Policy. Agenda item 2 reviewed the Block 1 mock test moderation schedule.",
    [
      action(
        "Circulate the approved IT and Assessment Data Handling Policy.",
        E.axMeena,
        "2026-11-05",
      ),
    ],
    "2026-10-21T06:00:00Z",
    "pending",
  ),
  aiSummary(
    S.hmMidYear,
    MIN.hmMidYearV1,
    "Agenda item 1 passed resolution HM-GC-2026/01 approving version 2 of the Studio Health and Safety Policy. Agenda item 2 noted the instrument maintenance reserve proposal.",
    [
      action(
        "Post the Studio Health and Safety Policy summary in practice rooms.",
        E.hmDaniel,
        "2026-07-05",
      ),
    ],
    "2026-06-19T03:00:00Z",
    "accepted",
    [E.hmWeiLing, "2026-06-21T03:30:00Z"],
  ),
];
