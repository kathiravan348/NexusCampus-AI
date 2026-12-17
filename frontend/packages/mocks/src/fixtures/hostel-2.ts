import type {
  AllocationSuggestion,
  MessSubscription,
  OutPass,
  RollCall,
  RollCallMark,
} from "@nexus/contracts";
import { BED_ALLOCATIONS, HOSTEL_ROOMS } from "./hostel";
import { PERSON, TENANT } from "./ids";
import { AUTHORISED_PICKUP, LEARNER } from "./ids-stage3";
import {
  ALLOCATION_SUGGESTION,
  BED_ALLOCATION,
  HOSTEL_BLOCK,
  HOSTEL_ROOM,
  MESS_SUBSCRIPTION,
  OUT_PASS,
  ROLL_CALL,
  ROLL_CALL_MARK,
} from "./ids-stage6-hostel";
import { GATE_STAFF } from "./visitors-gate";

const { riverside: RV, northbridge: NB } = TENANT;

function clientId(suffix: string): string {
  return `53ac000${suffix}-ed4a-4af1-8ab1-6c4a5b6c7d8e`;
}

const riversideNight: RollCall = {
  id: ROLL_CALL.rv.night,
  tenantId: RV,
  blockId: HOSTEL_BLOCK.rv.main,
  kind: "night",
  takenAt: "2026-12-17T20:00:00Z",
  takenByStaffProfileId: GATE_STAFF.rvLead,
  clientId: clientId("a"),
  deviceId: "dev-m53-rv-main",
};

const riversideAnnex: RollCall = {
  id: ROLL_CALL.rv.other,
  tenantId: RV,
  blockId: HOSTEL_BLOCK.rv.annex,
  kind: "other",
  takenAt: "2026-12-17T16:00:00Z",
  takenByStaffProfileId: GATE_STAFF.rv,
  clientId: clientId("b"),
  deviceId: null,
};

const northbridgeMorning: RollCall = {
  id: ROLL_CALL.nb.morning,
  tenantId: NB,
  blockId: HOSTEL_BLOCK.nb.main,
  kind: "morning",
  // 07:00 local time in New York.
  takenAt: "2026-12-18T12:00:00Z",
  takenByStaffProfileId: GATE_STAFF.nb,
  clientId: clientId("c"),
  deviceId: "dev-m53-nb-main",
};

export const ROLL_CALLS: readonly RollCall[] = [riversideAnnex, riversideNight, northbridgeMorning];

function mark(
  call: RollCall,
  id: string,
  learnerId: string,
  status: RollCallMark["status"],
  minutes: number,
  clientSuffix: string,
): RollCallMark {
  return {
    id,
    tenantId: call.tenantId,
    rollCallId: call.id,
    learnerId,
    status,
    at: new Date(Date.parse(call.takenAt) + minutes * 60_000).toISOString(),
    clientId: clientId(clientSuffix),
    deviceId: call.deviceId,
  };
}

export const ROLL_CALL_MARKS: readonly RollCallMark[] = [
  mark(riversideAnnex, ROLL_CALL_MARK.rv.annexPresent, LEARNER.rvLeo, "present", 1, "d"),
  mark(riversideNight, ROLL_CALL_MARK.rv.absent, LEARNER.rvOliver, "absent", 1, "e"),
  mark(riversideNight, ROLL_CALL_MARK.rv.onLeave, LEARNER.rvMia, "on_leave", 2, "f"),
  // The later mark corrects the absence and keeps the original in the log.
  mark(riversideNight, ROLL_CALL_MARK.rv.correction, LEARNER.rvOliver, "present", 7, "1"),
  mark(northbridgeMorning, ROLL_CALL_MARK.nb.onLeave, LEARNER.nbJordan, "on_leave", 1, "2"),
  mark(northbridgeMorning, ROLL_CALL_MARK.nb.present, LEARNER.nbSofia, "present", 2, "3"),
  mark(northbridgeMorning, ROLL_CALL_MARK.nb.sickBay, LEARNER.nbAiden, "sick_bay", 3, "4"),
];

type PassLifecycle = Pick<
  OutPass,
  | "collectorRefId"
  | "guardianApprovedAt"
  | "decidedAt"
  | "decidedByStaffProfileId"
  | "leftAt"
  | "returnedAt"
  | "updatedAt"
>;

function pass(input: Omit<OutPass, keyof PassLifecycle> & Partial<PassLifecycle>): OutPass {
  return {
    collectorRefId: null,
    guardianApprovedAt: null,
    decidedAt: null,
    decidedByStaffProfileId: null,
    leftAt: null,
    returnedAt: null,
    updatedAt: input.returnedAt ?? input.leftAt ?? input.decidedAt ?? input.createdAt,
    ...input,
  };
}

export const OUT_PASSES: readonly OutPass[] = [
  pass({
    id: OUT_PASS.rv.approved,
    tenantId: RV,
    learnerId: LEARNER.rvOliver,
    reason: "Family weekend",
    leaveAt: "2026-12-19T09:00:00Z",
    returnBy: "2026-12-20T17:00:00Z",
    collectorKind: "guardian",
    collectorRefId: PERSON.rvGrace,
    status: "approved",
    createdAt: "2026-12-16T10:00:00Z",
    guardianApprovedAt: "2026-12-16T11:00:00Z",
    decidedByStaffProfileId: GATE_STAFF.rvLead,
    decidedAt: "2026-12-16T12:00:00Z",
  }),
  pass({
    id: OUT_PASS.rv.returned,
    tenantId: RV,
    learnerId: LEARNER.rvMia,
    reason: "Family visit",
    leaveAt: "2026-12-17T17:00:00Z",
    returnBy: "2026-12-17T21:00:00Z",
    collectorKind: "authorised_person",
    collectorRefId: AUTHORISED_PICKUP.riverside,
    status: "returned",
    createdAt: "2026-12-16T13:00:00Z",
    guardianApprovedAt: "2026-12-16T14:00:00Z",
    decidedByStaffProfileId: GATE_STAFF.rvLead,
    decidedAt: "2026-12-17T09:00:00Z",
    leftAt: "2026-12-17T17:00:00Z",
    returnedAt: "2026-12-17T20:30:00Z",
  }),
  pass({
    id: OUT_PASS.rv.requested,
    tenantId: RV,
    learnerId: LEARNER.rvLeo,
    reason: "Family visit",
    leaveAt: "2026-12-19T10:00:00Z",
    returnBy: "2026-12-19T16:00:00Z",
    collectorKind: "staff",
    status: "requested",
    createdAt: "2026-12-18T10:00:00Z",
  }),
  pass({
    id: OUT_PASS.nb.overdue,
    tenantId: NB,
    learnerId: LEARNER.nbJordan,
    reason: "Family visit",
    leaveAt: "2026-12-17T20:00:00Z",
    returnBy: "2026-12-18T13:00:00Z",
    collectorKind: "transport",
    status: "overdue",
    createdAt: "2026-12-16T15:00:00Z",
    guardianApprovedAt: "2026-12-16T16:00:00Z",
    decidedByStaffProfileId: GATE_STAFF.nb,
    decidedAt: "2026-12-16T17:00:00Z",
    leftAt: "2026-12-17T20:00:00Z",
    updatedAt: "2026-12-18T14:00:00Z",
  }),
  pass({
    id: OUT_PASS.nb.out,
    tenantId: NB,
    learnerId: LEARNER.nbSofia,
    reason: "Personal appointment",
    leaveAt: "2026-12-18T14:00:00Z",
    returnBy: "2026-12-18T21:00:00Z",
    collectorKind: "staff",
    status: "out",
    createdAt: "2026-12-17T15:00:00Z",
    guardianApprovedAt: "2026-12-17T16:00:00Z",
    decidedByStaffProfileId: GATE_STAFF.nb,
    decidedAt: "2026-12-17T17:00:00Z",
    leftAt: "2026-12-18T14:00:00Z",
  }),
  pass({
    id: OUT_PASS.nb.rejected,
    tenantId: NB,
    learnerId: LEARNER.nbAiden,
    reason: "Family weekend",
    leaveAt: "2026-12-19T15:00:00Z",
    returnBy: "2026-12-20T22:00:00Z",
    collectorKind: "transport",
    status: "rejected",
    createdAt: "2026-12-17T15:00:00Z",
    decidedByStaffProfileId: GATE_STAFF.nb,
    decidedAt: "2026-12-17T17:00:00Z",
  }),
];

function subscribe(
  id: string,
  allocationId: string,
  services: MessSubscription["services"],
  dietTags: MessSubscription["dietTags"] = [],
): MessSubscription {
  const allocation = BED_ALLOCATIONS.find((row) => row.id === allocationId);
  const room = HOSTEL_ROOMS.find((row) => row.id === allocation?.roomId);
  if (!allocation || !room) throw new Error(`Missing room or allocation for ${id}`);
  return {
    id,
    tenantId: allocation.tenantId,
    learnerId: allocation.learnerId,
    blockId: room.blockId,
    fromDate: allocation.fromDate,
    toDate: "2026-12-31",
    services,
    dietTags,
  };
}

export const MESS_SUBSCRIPTIONS: readonly MessSubscription[] = [
  subscribe(MESS_SUBSCRIPTION.rv.first, BED_ALLOCATION.rv.first, ["breakfast", "dinner"]),
  subscribe(MESS_SUBSCRIPTION.rv.second, BED_ALLOCATION.rv.second, ["lunch", "dinner"], ["vegan"]),
  subscribe(MESS_SUBSCRIPTION.rv.third, BED_ALLOCATION.rv.third, [
    "breakfast",
    "lunch",
    "snack",
    "dinner",
  ]),
  subscribe(MESS_SUBSCRIPTION.nb.first, BED_ALLOCATION.nb.first, ["dinner"]),
  subscribe(
    MESS_SUBSCRIPTION.nb.second,
    BED_ALLOCATION.nb.second,
    ["breakfast", "lunch", "dinner"],
    ["vegetarian", "no_onion_garlic"],
  ),
  subscribe(MESS_SUBSCRIPTION.nb.third, BED_ALLOCATION.nb.third, ["breakfast", "dinner"]),
];

export const ALLOCATION_SUGGESTIONS: readonly AllocationSuggestion[] = [
  {
    id: ALLOCATION_SUGGESTION.rv.pending,
    tenantId: RV,
    blockId: HOSTEL_BLOCK.rv.main,
    aiGenerated: true,
    proposals: [{ learnerId: LEARNER.rvElla, roomId: HOSTEL_ROOM.rv.mainGround, bedNumber: 2 }],
    reasons: ["The accessible room matches the stated ground-floor preference."],
    decision: "pending",
    decidedAt: null,
    decidedByStaffProfileId: null,
    createdAt: "2026-12-18T10:00:00Z",
  },
  {
    id: ALLOCATION_SUGGESTION.rv.accepted,
    tenantId: RV,
    blockId: HOSTEL_BLOCK.rv.annex,
    aiGenerated: true,
    proposals: [{ learnerId: LEARNER.rvElla, roomId: HOSTEL_ROOM.rv.annexGround, bedNumber: 2 }],
    reasons: ["The room size matches the stated preference for a four-bed room."],
    decision: "accepted",
    decidedAt: "2026-12-18T09:30:00Z",
    decidedByStaffProfileId: GATE_STAFF.rv,
    createdAt: "2026-12-18T09:00:00Z",
  },
  {
    id: ALLOCATION_SUGGESTION.nb.edited,
    tenantId: NB,
    blockId: HOSTEL_BLOCK.nb.main,
    aiGenerated: true,
    proposals: [{ learnerId: LEARNER.nbNora, roomId: HOSTEL_ROOM.nb.mainSecond, bedNumber: 1 }],
    reasons: ["The room size matches the stated preference for a two-bed room."],
    decision: "edited",
    decidedAt: "2026-12-18T15:30:00Z",
    decidedByStaffProfileId: GATE_STAFF.nb,
    createdAt: "2026-12-18T15:00:00Z",
  },
  {
    id: ALLOCATION_SUGGESTION.nb.rejected,
    tenantId: NB,
    blockId: HOSTEL_BLOCK.nb.main,
    aiGenerated: true,
    proposals: [{ learnerId: LEARNER.nbNora, roomId: HOSTEL_ROOM.nb.mainFirst, bedNumber: 3 }],
    reasons: ["The room size matches the stated preference for a three-bed room."],
    decision: "rejected",
    decidedAt: "2026-12-17T15:30:00Z",
    decidedByStaffProfileId: GATE_STAFF.nb,
    createdAt: "2026-12-17T15:00:00Z",
  },
];
