import type { VisitorPass } from "@nexus/contracts";
import { STAFF_EMPLOYMENTS } from "./hr";
import { CAMPUS, TENANT } from "./ids";
import { STAFF_EMPLOYMENT as E } from "./ids-stage5-people";
import { VISITOR_PASS as V } from "./ids-stage6-gate";
import { ROLE_PROFILES } from "./role-profiles";

/** M60 visitor passes (NEX-512, D192 rules 1 and 5). Fictional visitors; document tails only. Gate log: `-2`. */

const { littleSteps: LS, riverside: RV, northbridge: NB, apex: AX, harmony: HM } = TENANT;

function profileOf(employmentId: string): string {
  const row = STAFF_EMPLOYMENTS.find((emp) => emp.id === employmentId);
  if (!row) throw new Error(`Missing staff employment ${employmentId}`);
  return row.staffProfileId;
}

export function learnerProfileOf(personId: string): string {
  const row = ROLE_PROFILES.find((p) => p.personId === personId && p.kind === "learner");
  if (!row) throw new Error(`Missing learner profile ${personId}`);
  return row.id;
}

export const GATE_STAFF = {
  ls: profileOf(E.lsArjun),
  rv: profileOf(E.rvTom),
  rvLead: profileOf(E.rvHelen),
  nb: profileOf(E.nbRobert),
  ax: profileOf(E.axKarthik),
  hm: profileOf(E.hmWeiLing),
};

type PassInput = Pick<
  VisitorPass,
  "id" | "tenantId" | "campusId" | "visitorName" | "kind" | "purpose" | "status"
> &
  Partial<VisitorPass> & { day: string; by: string };

function pass({ day, by, ...input }: PassInput): VisitorPass {
  const inside = input.status === "checked_in" || input.status === "checked_out";
  return {
    visitorPhone: null,
    organisation: null,
    hostStaffProfileId: by,
    expectedFrom: `${day}T03:30:00Z`,
    expectedTo: `${day}T11:30:00Z`,
    idDocumentKind: null,
    idDocumentLast4: null,
    photoFileId: null,
    badgeNumber: null,
    checkedInAt: inside ? `${day}T04:05:00Z` : null,
    checkedOutAt: input.status === "checked_out" ? `${day}T06:40:00Z` : null,
    deniedReason: null,
    deniedAt: input.status === "denied" ? `${day}T07:00:00Z` : null,
    createdByStaffProfileId: by,
    createdAt: `${day}T02:00:00Z`,
    updatedAt: inside || input.status === "denied" ? `${day}T07:00:00Z` : `${day}T02:00:00Z`,
    ...input,
  };
}

export const VISITOR_PASSES: readonly VisitorPass[] = [
  pass({
    id: V.lsGuardianVisit,
    tenantId: LS,
    campusId: CAMPUS.littleSteps,
    visitorName: "Meera Pillai",
    kind: "guardian_visit",
    purpose: "Settling-in meeting with the key worker",
    status: "checked_out",
    visitorPhone: "+919800000101",
    badgeNumber: "V-014",
    day: "2026-12-14",
    by: GATE_STAFF.ls,
  }),
  pass({
    id: V.lsPreRegistered,
    tenantId: LS,
    campusId: CAMPUS.littleSteps,
    visitorName: "Ravi Nair",
    kind: "official",
    purpose: "Fire safety inspection",
    status: "pre_registered",
    organisation: "City Fire Services",
    day: "2026-12-21",
    by: GATE_STAFF.ls,
  }),
  pass({
    id: V.rvContractor,
    tenantId: RV,
    campusId: CAMPUS.riversideNorth,
    visitorName: "Sam Carter",
    kind: "contractor",
    purpose: "Boiler service",
    status: "checked_out",
    organisation: "Northside Heating",
    idDocumentKind: "driving_licence",
    idDocumentLast4: "7Q21",
    badgeNumber: "C-102",
    day: "2026-12-15",
    by: GATE_STAFF.rv,
  }),
  pass({
    id: V.rvDenied,
    tenantId: RV,
    campusId: CAMPUS.riversideNorth,
    visitorName: "Alex Morgan",
    kind: "other",
    purpose: "Asked to collect a learner",
    status: "denied",
    deniedReason: "Not on the learner's authorised pickup list.",
    day: "2026-12-16",
    by: GATE_STAFF.rvLead,
  }),
  pass({
    id: V.rvPreRegistered,
    tenantId: RV,
    campusId: CAMPUS.riversideNorth,
    visitorName: "Grace Lee",
    kind: "guest",
    purpose: "Careers talk for Year 10",
    status: "pre_registered",
    day: "2026-12-22",
    by: GATE_STAFF.rv,
  }),
  pass({
    id: V.nbInterviewee,
    tenantId: NB,
    campusId: CAMPUS.northbridge,
    visitorName: "Daniel Okafor",
    kind: "interviewee",
    purpose: "Interview for lab technician",
    status: "checked_out",
    idDocumentKind: "passport",
    idDocumentLast4: "K482",
    day: "2026-12-15",
    by: GATE_STAFF.nb,
  }),
  pass({
    id: V.nbOfficialInside,
    tenantId: NB,
    campusId: CAMPUS.northbridge,
    visitorName: "Rekha Menon",
    kind: "official",
    purpose: "Accreditation site visit",
    status: "checked_in",
    organisation: "Regional Accreditation Board",
    badgeNumber: "O-007",
    day: "2026-12-17",
    by: GATE_STAFF.nb,
  }),
  pass({
    id: V.nbPreRegistered,
    tenantId: NB,
    campusId: CAMPUS.northbridge,
    visitorName: "Hannah Brooks",
    kind: "guest",
    purpose: "Guest lecture on climate data",
    status: "pre_registered",
    day: "2026-12-23",
    by: GATE_STAFF.nb,
  }),
  pass({
    id: V.axDelivery,
    tenantId: AX,
    campusId: CAMPUS.apex,
    visitorName: "Kumar Selvam",
    kind: "delivery",
    purpose: "Printed test booklets",
    status: "checked_out",
    organisation: "Chennai Print House",
    day: "2026-12-16",
    by: GATE_STAFF.ax,
  }),
  pass({
    id: V.axPreRegistered,
    tenantId: AX,
    campusId: CAMPUS.apex,
    visitorName: "Lakshmi Iyer",
    kind: "guardian_visit",
    purpose: "Progress meeting",
    status: "pre_registered",
    visitorPhone: "+919800000202",
    day: "2026-12-21",
    by: GATE_STAFF.ax,
  }),
  pass({
    id: V.hmGuest,
    tenantId: HM,
    campusId: CAMPUS.harmony,
    visitorName: "Tan Mei Hua",
    kind: "guest",
    purpose: "Piano masterclass",
    status: "checked_out",
    visitorPhone: "+6580000303",
    day: "2026-12-12",
    by: GATE_STAFF.hm,
  }),
  pass({
    id: V.hmCancelled,
    tenantId: HM,
    campusId: CAMPUS.harmony,
    visitorName: "Lim Jun Hao",
    kind: "contractor",
    purpose: "Piano tuning",
    status: "cancelled",
    day: "2026-12-18",
    by: GATE_STAFF.hm,
  }),
  pass({
    id: V.hmPreRegistered,
    tenantId: HM,
    campusId: CAMPUS.harmony,
    visitorName: "Nur Aisyah",
    kind: "guest",
    purpose: "Examiner briefing",
    status: "pre_registered",
    day: "2026-12-22",
    by: GATE_STAFF.hm,
  }),
];
