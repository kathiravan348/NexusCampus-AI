import type { CrisisLogEntry, MusterEntry, Reunification } from "@nexus/contracts";
import { PERSON, TENANT } from "./ids";
import { AUTHORISED_PICKUP, LEARNER } from "./ids-stage3";
import { VISITOR_PASS } from "./ids-stage6-gate";
import {
  CRISIS_LOG as C,
  EMERGENCY_EVENT as EV,
  MUSTER_ENTRY as M,
  REUNIFICATION as R,
} from "./ids-stage6-emergency";
import { GATE_STAFF as S, learnerProfileOf } from "./visitors-gate";

/**
 * M85 muster roll, reunifications and crisis log (NEX-513, D192 rules 1 and 2). Append-only: the later mark for a
 * person wins. No free text on muster rows; injury details live in M61, never here. A person releases each child.
 */

const { littleSteps: LS, riverside: RV, northbridge: NB, apex: AX, harmony: HM } = TENANT;

const A = "Assembly point A";
const clientId = (n: number) => `7b1f${String(n).padStart(4, "0")}-6c2d-4e3f-9a4b-1d2e3f4a5b6c`;

type MusterInput = Pick<
  MusterEntry,
  "id" | "tenantId" | "eventId" | "personKind" | "personRefId" | "status" | "at"
> &
  Partial<MusterEntry> & { n: number; by: string; device?: boolean };

function muster({ n, by, device = true, ...input }: MusterInput): MusterEntry {
  return {
    assemblyPoint: A,
    clientId: clientId(n),
    deviceId: device ? `dev-muster-${input.tenantId}` : null,
    recordedByStaffProfileId: by,
    ...input,
  };
}

const learner = (tenantId: string, personId: string) => ({
  tenantId,
  personKind: "learner" as const,
  personRefId: learnerProfileOf(personId),
});

/** A drill headcount: one learner marked on a device, one staff member marked at the desk a minute later. */
function drillPair(
  [learnerId, staffId]: [string, string],
  tenantId: string,
  eventId: string,
  [personId, staffProfileId]: [string, string],
  at: string,
  [n, by, assemblyPoint]: [number, string, string | null],
): MusterEntry[] {
  const later = new Date(Date.parse(at) + 60_000).toISOString().replace(".000", "");
  const common = { tenantId, eventId, status: "safe" as const, assemblyPoint, by };
  return [
    muster({ ...common, ...learner(tenantId, personId), id: learnerId, at, n }),
    muster({
      ...common,
      id: staffId,
      personKind: "staff",
      personRefId: staffProfileId,
      at: later,
      n: n + 1,
      device: false,
    }),
  ];
}

export const MUSTER_ENTRIES: readonly MusterEntry[] = [
  ...drillPair(
    [M.lsKavyaSafe, M.lsStaffSafe],
    LS,
    EV.lsFireDrill,
    [PERSON.lsKavya, S.ls],
    "2026-11-12T04:36:00Z",
    [1, S.ls, A],
  ),
  // Lockdown: people stay in their rooms, so no assembly point.
  ...drillPair(
    [M.rvDrillLeoSafe, M.rvDrillStaffSafe],
    RV,
    EV.rvLockdownDrill,
    [PERSON.rvLeo, S.rv],
    "2026-11-18T10:12:00Z",
    [3, S.rvLead, null],
  ),
  ...drillPair(
    [M.nbJordanSafe, M.nbStaffSafe],
    NB,
    EV.nbEvacuationDrill,
    [PERSON.nbJordan, S.nb],
    "2026-11-25T15:09:00Z",
    [5, S.nb, A],
  ),
  ...drillPair(
    [M.axVijaySafe, M.axStaffSafe],
    AX,
    EV.axShelterDrill,
    [PERSON.axVijay, S.ax],
    "2026-11-20T05:40:00Z",
    [7, S.ax, "மண்டபம்"],
  ),
  ...drillPair(
    [M.hmEthanSafe, M.hmStaffSafe],
    HM,
    EV.hmFireDrill,
    [PERSON.hmEthan, S.hm],
    "2026-12-02T02:08:00Z",
    [9, S.hm, A],
  ),
  // Riverside storm (real): Mia first marked missing, then safe; the later mark wins. No injury detail here.
  ...(
    [
      [M.rvMiaMissing, PERSON.rvMia, "missing", "2026-12-03T09:50:00Z", 11],
      [M.rvMiaSafe, PERSON.rvMia, "safe", "2026-12-03T10:05:00Z", 12],
      [M.rvOliverInjured, PERSON.rvOliver, "injured", "2026-12-03T09:52:00Z", 13],
    ] as const
  ).map(([id, personId, status, at, n]) =>
    muster({
      id,
      ...learner(RV, personId),
      eventId: EV.rvStorm,
      status,
      assemblyPoint: "Main hall",
      at,
      n,
      by: S.rv,
    }),
  ),
  muster({
    id: M.rvStaffSafe,
    tenantId: RV,
    personKind: "staff",
    personRefId: S.rvLead,
    eventId: EV.rvStorm,
    status: "safe",
    assemblyPoint: "Main hall",
    at: "2026-12-03T09:48:00Z",
    n: 14,
    by: S.rv,
    device: false,
  }),
  // Northbridge active shelter drill: a visitor on site and a learner off site.
  muster({
    id: M.nbActiveVisitorSafe,
    tenantId: NB,
    personKind: "visitor",
    personRefId: VISITOR_PASS.nbOfficialInside,
    eventId: EV.nbShelterDrillActive,
    status: "safe",
    assemblyPoint: null,
    at: "2026-12-17T05:06:00Z",
    n: 15,
    by: S.nb,
  }),
  muster({
    id: M.nbActiveSofiaOffSite,
    ...learner(NB, PERSON.nbSofia),
    eventId: EV.nbShelterDrillActive,
    status: "off_site",
    assemblyPoint: null,
    at: "2026-12-17T05:07:00Z",
    n: 16,
    by: S.nb,
  }),
];

type ReunificationInput = Pick<
  Reunification,
  | "id"
  | "tenantId"
  | "eventId"
  | "learnerId"
  | "collectorKind"
  | "collectorRefId"
  | "verification"
  | "releasedAt"
> & { n: number; by: string };

function reunification({ n, by, ...input }: ReunificationInput): Reunification {
  return {
    clientId: clientId(100 + n),
    deviceId: `dev-muster-${input.tenantId}`,
    recordedByStaffProfileId: by,
    ...input,
  };
}

export const REUNIFICATIONS: readonly Reunification[] = [
  reunification({
    id: R.lsRohanGuardian,
    tenantId: LS,
    eventId: EV.lsFireDrill,
    learnerId: LEARNER.lsRohan,
    collectorKind: "guardian",
    collectorRefId: PERSON.lsSunita,
    verification: "known_to_staff",
    releasedAt: "2026-11-12T05:20:00Z",
    n: 1,
    by: S.ls,
  }),
  reunification({
    id: R.lsIshaanStaff,
    tenantId: LS,
    eventId: EV.lsFireDrill,
    learnerId: LEARNER.lsIshaan,
    collectorKind: "staff",
    collectorRefId: null,
    verification: "known_to_staff",
    releasedAt: "2026-11-12T05:05:00Z",
    n: 2,
    by: S.ls,
  }),
  reunification({
    id: R.rvOliverGuardian,
    tenantId: RV,
    eventId: EV.rvStorm,
    learnerId: LEARNER.rvOliver,
    collectorKind: "guardian",
    collectorRefId: PERSON.rvGrace,
    verification: "photo_id",
    releasedAt: "2026-12-03T11:10:00Z",
    n: 3,
    by: S.rv,
  }),
  reunification({
    id: R.rvMiaAuthorised,
    tenantId: RV,
    eventId: EV.rvStorm,
    learnerId: LEARNER.rvMia,
    collectorKind: "authorised_person",
    collectorRefId: AUTHORISED_PICKUP.riverside,
    verification: "password",
    releasedAt: "2026-12-03T11:25:00Z",
    n: 4,
    by: S.rvLead,
  }),
];

const log = (
  id: string,
  kind: CrisisLogEntry["kind"],
  text: string,
  at: string,
  by: string,
): CrisisLogEntry => ({
  id,
  tenantId: RV,
  eventId: EV.rvStorm,
  kind,
  text,
  at,
  authorStaffProfileId: by,
});

export const CRISIS_LOG_ENTRIES: readonly CrisisLogEntry[] = [
  log(
    C.rvStormDecision,
    "decision",
    "Close both campuses at 13:00; outdoor lessons stop now.",
    "2026-12-03T09:25:00Z",
    S.rvLead,
  ),
  log(
    C.rvStormAction,
    "action",
    "Headcount started in the main hall; buses asked to arrive early.",
    "2026-12-03T09:45:00Z",
    S.rvLead,
  ),
  log(
    C.rvStormUpdate,
    "update",
    "All learners and staff accounted for in the main hall.",
    "2026-12-03T10:10:00Z",
    S.rv,
  ),
  log(
    C.rvStormStandDown,
    "decision",
    "All learners collected or on buses. Event closed.",
    "2026-12-03T13:30:00Z",
    S.rvLead,
  ),
];
