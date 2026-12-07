import type {
  GovernanceAgendaItem,
  GovernanceBody,
  GovernanceBodyKind,
  GovernanceBodyMember,
  GovernanceMeeting,
  GovernanceMeetingStatus,
  GovernanceMemberRole,
} from "@nexus/contracts";
import { STAFF_EMPLOYMENTS } from "./hr";
import { INSTITUTION as I, TENANT } from "./ids";
import {
  GOVERNANCE_BODY as B,
  GOVERNANCE_FILE as F,
  GOVERNANCE_MEETING as M,
} from "./ids-stage5-governance";
import { STAFF_EMPLOYMENT as E } from "./ids-stage5-people";
import { CREATED_AT, UPDATED_AT } from "./tenants";

const stamps = { createdAt: CREATED_AT, updatedAt: UPDATED_AT } as const;
const { littleSteps: LS, riverside: RV, northbridge: NB, apex: AX, harmony: HM } = TENANT;

function staffId(employmentId: string): string {
  const row = STAFF_EMPLOYMENTS.find((emp) => emp.id === employmentId);
  if (!row) throw new Error(`Missing staff employment ${employmentId}`);
  return row.staffProfileId;
}

const member = (employmentId: string, role: GovernanceMemberRole): GovernanceBodyMember => ({
  staffProfileId: staffId(employmentId),
  role,
});

function body(
  id: string,
  tenantId: string,
  institutionId: string | null,
  name: string,
  kind: GovernanceBodyKind,
  parentBodyId: string | null,
  members: readonly GovernanceBodyMember[],
  quorum: number,
): GovernanceBody {
  return {
    id,
    tenantId,
    institutionId,
    name,
    kind,
    parentBodyId,
    members: [...members],
    quorum,
    ...stamps,
  };
}

export const GOVERNANCE_BODIES: readonly GovernanceBody[] = [
  body(
    B.lsBoard,
    LS,
    I.littleSteps,
    "Little Steps Governing Board",
    "governing_board",
    null,
    [member(E.lsPriya, "chair"), member(E.lsArjun, "secretary")],
    2,
  ),
  body(
    B.rvBoard,
    RV,
    null,
    "Riverside Group Governing Board",
    "governing_board",
    null,
    [member(E.rvHelen, "chair"), member(E.rvTom, "secretary"), member(E.rvAmira, "member")],
    2,
  ),
  body(
    B.rvSafeguardingSub,
    RV,
    I.riversideSchool,
    "Safeguarding and Compliance Sub-Committee",
    "sub_committee",
    B.rvBoard,
    [member(E.rvAmira, "chair"), member(E.rvHelen, "member"), member(E.rvTom, "observer")],
    2,
  ),
  body(
    B.nbSenate,
    NB,
    I.northbridge,
    "Academic Senate",
    "academic_senate",
    null,
    [member(E.nbRobert, "chair"), member(E.nbElena, "secretary"), member(E.nbMarcus, "member")],
    2,
  ),
  body(
    B.axCommittee,
    AX,
    I.apex,
    "Academic Quality Committee",
    "committee",
    null,
    [member(E.axKarthik, "chair"), member(E.axMeena, "secretary"), member(E.axSuresh, "observer")],
    2,
  ),
  body(
    B.hmBoard,
    HM,
    I.harmony,
    "Academy Governance Committee",
    "committee",
    null,
    [member(E.hmWeiLing, "chair"), member(E.hmDaniel, "secretary"), member(E.hmPriya, "member")],
    2,
  ),
];

function agendaItem(
  order: number,
  title: string,
  presenterEmploymentId: string | null,
  paperFileIds: readonly string[] = [],
): GovernanceAgendaItem {
  return {
    order,
    title,
    presenterStaffProfileId: presenterEmploymentId ? staffId(presenterEmploymentId) : null,
    paperFileIds: [...paperFileIds],
  };
}

interface MeetingExtras {
  location?: string | null;
  status?: GovernanceMeetingStatus;
  packFileId?: string | null;
  cancelReason?: string | null;
}

function meeting(
  id: string,
  bodyId: string,
  title: string,
  startsAt: string,
  endsAt: string,
  agenda: readonly GovernanceAgendaItem[],
  x: MeetingExtras = {},
): GovernanceMeeting {
  const parent = GOVERNANCE_BODIES.find((row) => row.id === bodyId);
  if (!parent) throw new Error(`Missing governance body ${bodyId}`);
  return {
    id,
    tenantId: parent.tenantId,
    bodyId,
    title,
    startsAt,
    endsAt,
    location: x.location === undefined ? null : x.location,
    status: x.status ?? "held",
    agenda: [...agenda],
    packFileId: x.packFileId ?? null,
    cancelReason: x.cancelReason ?? null,
    ...stamps,
  };
}

export const GOVERNANCE_MEETINGS: readonly GovernanceMeeting[] = [
  meeting(
    M.lsTerm2Held,
    B.lsBoard,
    "Term 2 Governing Board Meeting",
    "2026-10-15T04:30:00Z",
    "2026-10-15T06:00:00Z",
    [
      agendaItem(1, "Safeguarding policy annual review", E.lsPriya, [F.lsPaper1]),
      agendaItem(2, "Outdoor play equipment maintenance schedule", E.lsArjun),
    ],
    { location: "Indiranagar Centre Office", packFileId: F.lsPack1 },
  ),
  meeting(
    M.rvAutumnHeld,
    B.rvBoard,
    "Autumn Term Group Board Meeting",
    "2026-10-08T09:00:00Z",
    "2026-10-08T11:30:00Z",
    [
      agendaItem(1, "Approval of previous meeting minutes", E.rvHelen, [F.rvPaper1]),
      agendaItem(2, "Group safeguarding policy adoption", E.rvAmira, [F.rvPaper2]),
      agendaItem(3, "Spring term capital reserve allocation", E.rvTom),
    ],
    { location: "North Campus Council Room", packFileId: F.rvPack1 },
  ),
  meeting(
    M.rvSubScheduled,
    B.rvSafeguardingSub,
    "Spring Term Safeguarding Review",
    "2027-01-14T10:00:00Z",
    "2027-01-14T11:30:00Z",
    [
      agendaItem(1, "Termly safeguarding policy acknowledgement audit", E.rvAmira, [F.rvPaper3]),
      agendaItem(2, "Any other business", null),
    ],
    { location: "South Campus Meeting Room", status: "scheduled" },
  ),
  meeting(
    M.nbFallHeld,
    B.nbSenate,
    "Fall Semester Academic Senate",
    "2026-10-12T14:00:00Z",
    "2026-10-12T16:30:00Z",
    [
      agendaItem(1, "Academic integrity policy revision", E.nbRobert, [F.nbPaper1]),
      agendaItem(2, "Visiting transfer credit framework", E.nbElena, [F.nbPaper2]),
    ],
    { location: "Senate Chamber", packFileId: F.nbPack1 },
  ),
  meeting(
    M.nbWinterCancelled,
    B.nbSenate,
    "Extraordinary Senate Session on Calendar Adjustment",
    "2026-11-19T15:00:00Z",
    "2026-11-19T16:30:00Z",
    [agendaItem(1, "Proposed spring examination timetable revision", E.nbMarcus)],
    {
      status: "cancelled",
      cancelReason: "Deferred to the regular spring semester senate meeting due to quorum.",
    },
  ),
  meeting(
    M.axBlock1Held,
    B.axCommittee,
    "Block 1 Academic Quality Review",
    "2026-10-20T05:00:00Z",
    "2026-10-20T06:30:00Z",
    [
      agendaItem(1, "IT and assessment data handling policy approval", E.axKarthik, [F.axPaper1]),
      agendaItem(2, "Mock test schedule moderation", E.axMeena),
    ],
    { location: "Chennai Academic Office", packFileId: F.axPack1 },
  ),
  meeting(
    M.hmMidYearHeld,
    B.hmBoard,
    "Mid-Year Governance Committee Meeting",
    "2026-06-18T02:00:00Z",
    "2026-06-18T03:30:00Z",
    [
      agendaItem(1, "Studio health and safety policy update", E.hmWeiLing, [F.hmPaper1]),
      agendaItem(2, "Instrument maintenance reserve proposal", E.hmDaniel),
    ],
    { location: "Studio Conference Room", packFileId: F.hmPack1 },
  ),
];
