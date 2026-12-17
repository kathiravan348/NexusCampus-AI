import type { GateLogEntry, GateRestriction } from "@nexus/contracts";
import { CAMPUS, PERSON, TENANT } from "./ids";
import { LEARNER } from "./ids-stage3";
import { GATE, GATE_LOG as L, GATE_RESTRICTION as R, VISITOR_PASS as V } from "./ids-stage6-gate";
import { GATE_STAFF, learnerProfileOf } from "./visitors-gate";

/** M60 append-only gate log (L3) and gate restrictions (NEX-512, D192 rule 1). Restriction notes are restricted. */

const { littleSteps: LS, riverside: RV, northbridge: NB, apex: AX, harmony: HM } = TENANT;

type EntryInput = Pick<GateLogEntry, "id" | "tenantId" | "campusId" | "gateId" | "at"> &
  Partial<GateLogEntry> & { n: number; by: string };

function entry({ n, by, ...input }: EntryInput): GateLogEntry {
  return {
    direction: "in",
    subjectKind: "visitor",
    subjectRefId: null,
    vehiclePlate: null,
    method: "badge",
    correctsEntryId: null,
    clientId: `6a0e${String(n).padStart(4, "0")}-5b1c-4d2e-8f3a-0c1d2e3f4a5b`,
    deviceId: `dev-${input.gateId}`,
    recordedByStaffProfileId: by,
    ...input,
  };
}

const ls = {
  tenantId: LS,
  campusId: CAMPUS.littleSteps,
  gateId: GATE.littleSteps,
  by: GATE_STAFF.ls,
};
const rv = {
  tenantId: RV,
  campusId: CAMPUS.riversideNorth,
  gateId: GATE.riversideNorth,
  by: GATE_STAFF.rv,
};
const nb = {
  tenantId: NB,
  campusId: CAMPUS.northbridge,
  gateId: GATE.northbridge,
  by: GATE_STAFF.nb,
};
const ax = { tenantId: AX, campusId: CAMPUS.apex, gateId: GATE.apex, by: GATE_STAFF.ax };
const hm = { tenantId: HM, campusId: CAMPUS.harmony, gateId: GATE.harmony, by: GATE_STAFF.hm };
const learnerOut = { direction: "out", subjectKind: "learner", method: "card" } as const;

export const GATE_LOG_ENTRIES: readonly GateLogEntry[] = [
  entry({
    ...ls,
    n: 1,
    id: L.lsGuardianIn,
    at: "2026-12-14T04:05:00Z",
    subjectRefId: V.lsGuardianVisit,
  }),
  entry({
    ...ls,
    n: 2,
    id: L.lsGuardianOut,
    at: "2026-12-14T06:40:00Z",
    direction: "out",
    subjectRefId: V.lsGuardianVisit,
  }),
  entry({
    ...ls,
    ...learnerOut,
    n: 3,
    id: L.lsLearnerOut,
    at: "2026-12-15T07:10:00Z",
    subjectRefId: learnerProfileOf(PERSON.lsRohan),
  }),
  entry({
    ...rv,
    n: 4,
    id: L.rvContractorIn,
    at: "2026-12-15T04:05:00Z",
    subjectRefId: V.rvContractor,
  }),
  entry({
    ...rv,
    n: 5,
    id: L.rvContractorOut,
    at: "2026-12-15T06:40:00Z",
    direction: "out",
    subjectRefId: V.rvContractor,
  }),
  entry({
    ...rv,
    ...learnerOut,
    n: 6,
    id: L.rvLearnerOut,
    at: "2026-12-16T09:20:00Z",
    subjectRefId: learnerProfileOf(PERSON.rvMia),
  }),
  entry({
    ...rv,
    n: 7,
    id: L.rvVehicleIn,
    at: "2026-12-16T02:50:00Z",
    subjectKind: "vehicle",
    vehiclePlate: "RV12 KTE",
    method: "manual",
    deviceId: null,
  }),
  entry({
    ...nb,
    n: 8,
    id: L.nbIntervieweeIn,
    at: "2026-12-15T04:05:00Z",
    subjectRefId: V.nbInterviewee,
  }),
  entry({
    ...nb,
    n: 9,
    id: L.nbIntervieweeOutWrong,
    at: "2026-12-15T05:40:00Z",
    direction: "out",
    subjectRefId: V.nbOfficialInside,
    method: "manual",
    deviceId: null,
  }),
  entry({
    ...nb,
    n: 10,
    id: L.nbIntervieweeOutFixed,
    at: "2026-12-15T06:40:00Z",
    direction: "out",
    subjectRefId: V.nbInterviewee,
    correctsEntryId: L.nbIntervieweeOutWrong,
  }),
  entry({
    ...nb,
    n: 11,
    id: L.nbOfficialIn,
    at: "2026-12-17T04:05:00Z",
    subjectRefId: V.nbOfficialInside,
  }),
  entry({
    ...ax,
    n: 12,
    id: L.axDeliveryIn,
    at: "2026-12-16T04:05:00Z",
    subjectRefId: V.axDelivery,
    method: "qr",
  }),
  entry({
    ...ax,
    n: 13,
    id: L.axDeliveryOut,
    at: "2026-12-16T06:40:00Z",
    direction: "out",
    subjectRefId: V.axDelivery,
    method: "qr",
  }),
  entry({ ...hm, n: 14, id: L.hmGuestIn, at: "2026-12-12T04:05:00Z", subjectRefId: V.hmGuest }),
  entry({
    ...hm,
    n: 15,
    id: L.hmGuestOut,
    at: "2026-12-12T06:40:00Z",
    direction: "out",
    subjectRefId: V.hmGuest,
  }),
];

export const GATE_RESTRICTIONS: readonly GateRestriction[] = [
  {
    id: R.lsPickupBlocked,
    tenantId: LS,
    kind: "pickup_blocked",
    subjectName: "Vikram Rao",
    learnerId: LEARNER.lsRohan,
    note: "Court order on file; call the head of centre.",
    activeFrom: "2026-09-01",
    activeTo: null,
    createdByStaffProfileId: GATE_STAFF.ls,
    createdAt: "2026-09-01T04:00:00Z",
  },
  {
    id: R.rvCustodyLimit,
    tenantId: RV,
    kind: "custody_limit",
    subjectName: "Chris Walker",
    learnerId: LEARNER.rvMia,
    note: "Weekday pickups only; check the custody schedule.",
    activeFrom: "2026-10-01",
    activeTo: "2027-07-31",
    createdByStaffProfileId: GATE_STAFF.rvLead,
    createdAt: "2026-10-01T04:00:00Z",
  },
  {
    id: R.nbDenyEntry,
    tenantId: NB,
    kind: "deny_entry",
    subjectName: "Former contractor (J. Doyle)",
    learnerId: null,
    note: "Access withdrawn by facilities.",
    activeFrom: "2026-11-10",
    activeTo: null,
    createdByStaffProfileId: GATE_STAFF.nb,
    createdAt: "2026-11-10T04:00:00Z",
  },
  {
    id: R.nbDenyEntryEnded,
    tenantId: NB,
    kind: "deny_entry",
    subjectName: "Sales visitor (M. Grant)",
    learnerId: null,
    note: "Repeated unannounced visits.",
    activeFrom: "2026-03-01",
    activeTo: "2026-06-30",
    createdByStaffProfileId: GATE_STAFF.nb,
    createdAt: "2026-03-01T04:00:00Z",
  },
];
