import type { MaintenanceAiTriage, MaintenancePlan } from "@nexus/contracts";
import { MAINTENANCE_TICKETS } from "./facilities";
import { STAFF_EMPLOYMENTS } from "./hr";
import { TENANT } from "./ids";
import { ROOM } from "./ids-stage3";
import {
  MAINTENANCE_AI_TRIAGE as MT,
  MAINTENANCE_PLAN as MP,
  MAINTENANCE_TICKET as TK,
} from "./ids-stage5-facilities";
import { STAFF_EMPLOYMENT as STAFF } from "./ids-stage5-people";
import { ASSET } from "./ids-stage5-stock";
import { CREATED_AT, UPDATED_AT } from "./tenants";

const stamps = { createdAt: CREATED_AT, updatedAt: UPDATED_AT } as const;
const { littleSteps: LS, riverside: RV, northbridge: NB, apex: AX, harmony: HM } = TENANT;

function staffId(employmentId: string): string {
  const row = STAFF_EMPLOYMENTS.find((emp) => emp.id === employmentId);
  if (!row) throw new Error(`Missing employment ${employmentId}`);
  return row.staffProfileId;
}

type PlanTarget =
  | { readonly assetId: string; readonly roomId?: null }
  | { readonly roomId: string; readonly assetId?: null };

function plan(
  id: string,
  tenantId: string,
  target: PlanTarget,
  title: string,
  schedule: readonly [everyDays: number, lastDoneOn: string | null, nextDueOn: string],
  assignedEmploymentId: string | null,
  active = true,
): MaintenancePlan {
  return {
    id,
    tenantId,
    assetId: target.assetId ?? null,
    roomId: target.roomId ?? null,
    title,
    everyDays: schedule[0],
    lastDoneOn: schedule[1],
    nextDueOn: schedule[2],
    assignedToStaffProfileId: assignedEmploymentId ? staffId(assignedEmploymentId) : null,
    active,
    ...stamps,
  };
}

export const MAINTENANCE_PLANS: readonly MaintenancePlan[] = [
  plan(
    MP.lsPlayroom,
    LS,
    { roomId: ROOM.ls[1] },
    "Playroom surface and mat safety check",
    [30, "2026-10-15", "2026-11-14"],
    STAFF.lsArjun,
  ),
  plan(
    MP.rvProjector,
    RV,
    { assetId: ASSET.rvProjector },
    "Classroom projector filter and lamp check",
    [90, "2026-09-10", "2026-12-09"],
    STAFF.rvTom,
  ),
  plan(
    MP.rvScienceLab,
    RV,
    { roomId: ROOM.rvNorth[1] },
    "Science lab fume hood and eyewash flush",
    [14, "2026-11-02", "2026-11-16"],
    STAFF.rvAmira,
  ),
  plan(
    MP.nbCentrifuge,
    NB,
    { assetId: ASSET.nbCentrifuge },
    "Bench centrifuge rotor balance and seal service",
    [180, "2026-09-01", "2027-02-28"],
    STAFF.nbElena,
  ),
  plan(
    MP.axAnnex,
    AX,
    { assetId: ASSET.axClassroom },
    "Modular classroom roof seal and earthing inspection",
    [90, null, "2026-12-01"],
    STAFF.axKarthik,
  ),
  plan(
    MP.hmRecital,
    HM,
    { roomId: ROOM.hm[1] },
    "Recital room climate and acoustic check",
    [60, "2026-09-15", "2026-11-14"],
    null,
    false,
  ),
];

type TriageExtras = Partial<
  Pick<
    MaintenanceAiTriage,
    "finalCategory" | "finalPriority" | "decidedByStaffProfileId" | "decidedAt"
  >
>;

function triage(
  id: string,
  ticketId: string,
  suggestedCategory: MaintenanceAiTriage["suggestedCategory"],
  suggestedPriority: MaintenanceAiTriage["suggestedPriority"],
  reasons: readonly string[],
  createdAt: string,
  decision: MaintenanceAiTriage["decision"],
  extras: TriageExtras = {},
): MaintenanceAiTriage {
  const row = MAINTENANCE_TICKETS.find((item) => item.id === ticketId);
  if (!row) throw new Error(`Missing maintenance ticket ${ticketId}`);
  return {
    id,
    tenantId: row.tenantId,
    ticketId,
    aiGenerated: true,
    suggestedCategory,
    suggestedPriority,
    reasons: [...reasons],
    createdAt,
    decision,
    finalCategory: null,
    finalPriority: null,
    decidedByStaffProfileId: null,
    decidedAt: null,
    ...extras,
  };
}

/** Reasons cite only the ticket's category, asset or location — never a personal value (A-4, A-5). */
export const MAINTENANCE_AI_TRIAGES: readonly MaintenanceAiTriage[] = [
  triage(
    MT.lsCarpentry,
    TK.lsCarpentry,
    "carpentry",
    "normal",
    [
      "Ticket references storage shelf asset LS-SHELF and loose bracket.",
      "Standard carpentry priority applied for classroom furniture.",
    ],
    "2026-11-08T05:05:00Z",
    "accepted",
    { decidedByStaffProfileId: staffId(STAFF.lsPriya), decidedAt: "2026-11-08T05:30:00Z" },
  ),
  triage(
    MT.rvPlumbing,
    TK.rvPlumbing,
    "plumbing",
    "high",
    [
      "Active water leak reported at North Science Lab sink bay 2.",
      "Plumbing leak in a laboratory room matched high priority.",
    ],
    "2026-11-11T09:20:00Z",
    "edited",
    {
      finalCategory: "plumbing",
      finalPriority: "urgent",
      decidedByStaffProfileId: staffId(STAFF.rvHelen),
      decidedAt: "2026-11-11T09:30:00Z",
    },
  ),
  triage(
    MT.nbElectrical,
    TK.nbElectrical,
    "electrical",
    "high",
    [
      "Repeated circuit trip reported in Computing Lab 1.",
      "Electrical fault in an active lab room suggests high priority.",
    ],
    "2026-11-12T13:05:00Z",
    "pending",
  ),
  triage(
    MT.axCivil,
    TK.axCivil,
    "other",
    "normal",
    [
      "Roof joint strip issue logged for asset AX-PREFAB at Teaching Annex walkway.",
      "Exterior wear without interior leak matched normal priority.",
    ],
    "2026-11-10T04:35:00Z",
    "rejected",
    { decidedByStaffProfileId: staffId(STAFF.axKarthik), decidedAt: "2026-11-10T05:00:00Z" },
  ),
  triage(
    MT.hmOther,
    TK.hmOther,
    "carpentry",
    "low",
    [
      "Panel latch alignment issue at Main lobby noticeboard.",
      "Non-blocking fixture adjustment matched low priority.",
    ],
    "2026-11-12T03:05:00Z",
    "pending",
  ),
];
