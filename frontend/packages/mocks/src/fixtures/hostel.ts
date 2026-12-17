import type { BedAllocation, HostelBlock, HostelRoom } from "@nexus/contracts";
import { CAMPUS, TENANT } from "./ids";
import { LEARNER } from "./ids-stage3";
import { BED_ALLOCATION, HOSTEL_BLOCK, HOSTEL_ROOM } from "./ids-stage6-hostel";
import { GATE_STAFF } from "./visitors-gate";

const { riverside: RV, northbridge: NB } = TENANT;

export const HOSTEL_BLOCKS: readonly HostelBlock[] = [
  {
    id: HOSTEL_BLOCK.rv.main,
    tenantId: RV,
    campusId: CAMPUS.riversideNorth,
    name: "Willow House",
    gender: "mixed",
    wardenStaffProfileIds: [GATE_STAFF.rvLead, GATE_STAFF.rv],
    active: true,
  },
  {
    id: HOSTEL_BLOCK.rv.annex,
    tenantId: RV,
    campusId: CAMPUS.riversideNorth,
    name: "Alder House",
    gender: "mixed",
    wardenStaffProfileIds: [GATE_STAFF.rv],
    active: true,
  },
  {
    id: HOSTEL_BLOCK.nb.main,
    tenantId: NB,
    campusId: CAMPUS.northbridge,
    name: "Birch Hall",
    gender: "mixed",
    wardenStaffProfileIds: [GATE_STAFF.nb],
    active: true,
  },
  {
    id: HOSTEL_BLOCK.nb.annex,
    tenantId: NB,
    campusId: CAMPUS.northbridge,
    name: "Maple Hall",
    gender: "mixed",
    wardenStaffProfileIds: [GATE_STAFF.nb],
    active: false,
  },
];

function room(
  id: string,
  tenantId: string,
  blockId: string,
  number: string,
  floor: number,
  beds: number,
  flags: Pick<HostelRoom, "accessible" | "active"> = { accessible: false, active: true },
): HostelRoom {
  return { id, tenantId, blockId, number, floor, beds, ...flags };
}

export const HOSTEL_ROOMS: readonly HostelRoom[] = [
  room(HOSTEL_ROOM.rv.mainGround, RV, HOSTEL_BLOCK.rv.main, "G01", 0, 2, {
    accessible: true,
    active: true,
  }),
  room(HOSTEL_ROOM.rv.mainFirst, RV, HOSTEL_BLOCK.rv.main, "101", 1, 3),
  room(HOSTEL_ROOM.rv.mainSecond, RV, HOSTEL_BLOCK.rv.main, "201", 2, 2),
  room(HOSTEL_ROOM.rv.annexGround, RV, HOSTEL_BLOCK.rv.annex, "G01", 0, 4),
  room(HOSTEL_ROOM.rv.annexFirst, RV, HOSTEL_BLOCK.rv.annex, "101", 1, 2),
  room(HOSTEL_ROOM.rv.annexSecond, RV, HOSTEL_BLOCK.rv.annex, "201", 2, 2),
  room(HOSTEL_ROOM.nb.mainGround, NB, HOSTEL_BLOCK.nb.main, "G01", 0, 2),
  room(HOSTEL_ROOM.nb.mainFirst, NB, HOSTEL_BLOCK.nb.main, "101", 1, 3),
  room(HOSTEL_ROOM.nb.mainSecond, NB, HOSTEL_BLOCK.nb.main, "201", 2, 2),
  room(HOSTEL_ROOM.nb.annexGround, NB, HOSTEL_BLOCK.nb.annex, "G01", 0, 4),
  room(HOSTEL_ROOM.nb.annexFirst, NB, HOSTEL_BLOCK.nb.annex, "101", 1, 2),
  room(HOSTEL_ROOM.nb.annexSecond, NB, HOSTEL_BLOCK.nb.annex, "201", 2, 2, {
    accessible: false,
    active: false,
  }),
];

function allocation(
  id: string,
  tenantId: string,
  roomId: string,
  bedNumber: number,
  learnerId: string,
  allocatedByStaffProfileId: string,
  toDate: string | null = null,
): BedAllocation {
  return {
    id,
    tenantId,
    roomId,
    bedNumber,
    learnerId,
    fromDate: "2026-09-01",
    toDate,
    status: toDate === null ? "active" : "ended",
    endedReason: toDate === null ? null : "Moved to day attendance",
    allocatedByStaffProfileId,
    createdAt: "2026-08-28T14:00:00Z",
  };
}

export const BED_ALLOCATIONS: readonly BedAllocation[] = [
  allocation(
    BED_ALLOCATION.rv.first,
    RV,
    HOSTEL_ROOM.rv.mainGround,
    1,
    LEARNER.rvOliver,
    GATE_STAFF.rvLead,
  ),
  allocation(
    BED_ALLOCATION.rv.second,
    RV,
    HOSTEL_ROOM.rv.mainFirst,
    1,
    LEARNER.rvMia,
    GATE_STAFF.rvLead,
  ),
  allocation(
    BED_ALLOCATION.rv.third,
    RV,
    HOSTEL_ROOM.rv.annexGround,
    1,
    LEARNER.rvLeo,
    GATE_STAFF.rv,
  ),
  allocation(
    BED_ALLOCATION.rv.ended,
    RV,
    HOSTEL_ROOM.rv.mainSecond,
    1,
    LEARNER.rvElla,
    GATE_STAFF.rvLead,
    "2026-11-30",
  ),
  allocation(
    BED_ALLOCATION.nb.first,
    NB,
    HOSTEL_ROOM.nb.mainFirst,
    1,
    LEARNER.nbJordan,
    GATE_STAFF.nb,
  ),
  allocation(
    BED_ALLOCATION.nb.second,
    NB,
    HOSTEL_ROOM.nb.mainFirst,
    2,
    LEARNER.nbSofia,
    GATE_STAFF.nb,
  ),
  allocation(
    BED_ALLOCATION.nb.third,
    NB,
    HOSTEL_ROOM.nb.mainGround,
    1,
    LEARNER.nbAiden,
    GATE_STAFF.nb,
  ),
];
