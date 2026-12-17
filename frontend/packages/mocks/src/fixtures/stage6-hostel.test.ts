import {
  AllocationDecisionSchema,
  AllocationSuggestionSchema,
  BedAllocationSchema,
  CollectorKindSchema,
  HostelBlockSchema,
  HostelRoomSchema,
  MessSubscriptionSchema,
  OutPassSchema,
  OutPassStatusSchema,
  RollCallKindSchema,
  RollCallMarkSchema,
  RollCallSchema,
  RollCallStatusSchema,
} from "@nexus/contracts";
import { describe, expect, it } from "vitest";
import { REUNIFICATIONS } from "./emergency-2";
import { BED_ALLOCATIONS, HOSTEL_BLOCKS, HOSTEL_ROOMS } from "./hostel";
import {
  ALLOCATION_SUGGESTIONS,
  MESS_SUBSCRIPTIONS,
  OUT_PASSES,
  ROLL_CALL_MARKS,
  ROLL_CALLS,
} from "./hostel-2";
import { PERSON, TENANT } from "./ids";
import { AUTHORISED_PICKUP, LEARNER } from "./ids-stage3";
import * as IDS from "./ids-stage6-hostel";
import { ROLE_PROFILES } from "./role-profiles";
import { STAGE6_ENTITLEMENTS } from "./stage6-access";
import { CAMPUSES, INSTITUTIONS } from "./tenants";
import { learnerProfileOf } from "./visitors-gate";

const tenantIds = [TENANT.riverside, TENANT.northbridge];
const fixtureSets = [
  [HostelBlockSchema, HOSTEL_BLOCKS, IDS.HOSTEL_BLOCK, "m53hb"],
  [HostelRoomSchema, HOSTEL_ROOMS, IDS.HOSTEL_ROOM, "m53hr"],
  [BedAllocationSchema, BED_ALLOCATIONS, IDS.BED_ALLOCATION, "m53ba"],
  [RollCallSchema, ROLL_CALLS, IDS.ROLL_CALL, "m53rc"],
  [RollCallMarkSchema, ROLL_CALL_MARKS, IDS.ROLL_CALL_MARK, "m53rm"],
  [OutPassSchema, OUT_PASSES, IDS.OUT_PASS, "m53op"],
  [MessSubscriptionSchema, MESS_SUBSCRIPTIONS, IDS.MESS_SUBSCRIPTION, "m53ms"],
  [AllocationSuggestionSchema, ALLOCATION_SUGGESTIONS, IDS.ALLOCATION_SUGGESTION, "m53as"],
] as const;

const blocks = new Map(HOSTEL_BLOCKS.map((row) => [row.id, row]));
const rooms = new Map(HOSTEL_ROOMS.map((row) => [row.id, row]));
const calls = new Map(ROLL_CALLS.map((row) => [row.id, row]));
const profiles = new Map(ROLE_PROFILES.map((profile) => [profile.id, profile]));
const learners = new Map<string, string>(
  (Object.keys(LEARNER) as (keyof typeof LEARNER)[]).map((key) => [
    LEARNER[key],
    learnerProfileOf(PERSON[key]),
  ]),
);
const activeAllocations = BED_ALLOCATIONS.filter((row) => row.status === "active");

function expectStaff(profileId: string, tenantId: string) {
  expect(profiles.get(profileId), profileId).toMatchObject({ tenantId, kind: "staff" });
}

function expectLearner(learnerId: string, tenantId: string) {
  expect(profiles.get(learners.get(learnerId) ?? ""), learnerId).toMatchObject({
    tenantId,
    kind: "learner",
  });
}

function localDate(tenantId: string, timestamp: string) {
  const institution = INSTITUTIONS.find((row) => row.tenantId === tenantId);
  if (!institution) throw new Error(`Missing institution for ${tenantId}`);
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: institution.locale.timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(timestamp));
}

describe("Stage 6 M53 hostel fixtures (NEX-544)", () => {
  it("parses every row and uses each stable ID once for an entitled demo tenant", () => {
    const entitled = STAGE6_ENTITLEMENTS.filter((row) => row.moduleId === "M53" && row.enabled);
    expect(entitled.map((row) => row.tenantId).sort()).toEqual([...tenantIds].sort());
    const allIds: string[] = [];
    for (const [schema, rows, ids, prefix] of fixtureSets) {
      for (const [slug, group] of Object.entries(ids)) {
        const ownRows = rows.filter((row) => row.tenantId === `ten-${slug}`);
        expect(ownRows.map((row) => row.id).sort()).toEqual(Object.values(group).sort());
      }
      for (const row of rows) {
        expect(schema.safeParse(row).error, row.id).toBeUndefined();
        expect(tenantIds, row.id).toContain(row.tenantId);
        expect(row.id).toMatch(new RegExp(`^${prefix}-${row.tenantId.slice(4)}-`));
        allIds.push(row.id);
      }
    }
    expect(new Set(allIds).size).toBe(allIds.length);
  });

  it("links mixed blocks, rooms and wardens within each tenant", () => {
    for (const tenantId of tenantIds) {
      expect(HOSTEL_BLOCKS.filter((row) => row.tenantId === tenantId)).toHaveLength(2);
    }
    expect(HOSTEL_BLOCKS.filter((row) => !row.active)).toHaveLength(1);
    expect(HOSTEL_ROOMS.filter((row) => !row.active)).toHaveLength(1);
    expect(HOSTEL_ROOMS.filter((row) => row.accessible)).toHaveLength(1);
    for (const block of HOSTEL_BLOCKS) {
      expect(block.gender).toBe("mixed");
      expect(CAMPUSES.find((row) => row.id === block.campusId)).toMatchObject({
        tenantId: block.tenantId,
      });
      for (const warden of block.wardenStaffProfileIds) expectStaff(warden, block.tenantId);
      const ownRooms = HOSTEL_ROOMS.filter((row) => row.blockId === block.id);
      expect([3, 4]).toContain(ownRooms.length);
      expect(new Set(ownRooms.map((row) => row.number)).size).toBe(ownRooms.length);
    }
    for (const room of HOSTEL_ROOMS) {
      expect(blocks.get(room.blockId)).toMatchObject({ tenantId: room.tenantId });
    }
  });

  it("allocates active rooms within capacity and keeps one ended allocation", () => {
    const ended = BED_ALLOCATIONS.filter((row) => row.status === "ended");
    expect(ended).toHaveLength(1);
    expect(ended[0]).toMatchObject({
      toDate: expect.any(String),
      endedReason: "Moved to day attendance",
    });
    for (const allocation of BED_ALLOCATIONS) {
      const room = rooms.get(allocation.roomId);
      expect(room).toMatchObject({ tenantId: allocation.tenantId, active: true });
      expect(blocks.get(room?.blockId ?? "")).toMatchObject({ active: true });
      expect(allocation.bedNumber).toBeLessThanOrEqual(room?.beds ?? 0);
      expectLearner(allocation.learnerId, allocation.tenantId);
      expectStaff(allocation.allocatedByStaffProfileId, allocation.tenantId);
    }
    for (const tenantId of tenantIds) {
      const ownRows = activeAllocations.filter((row) => row.tenantId === tenantId);
      expect(ownRows.length).toBeGreaterThanOrEqual(3);
      expect(new Set(ownRows.map((row) => row.learnerId)).size).toBe(ownRows.length);
      expect(new Set(ownRows.map((row) => `${row.roomId}:${row.bedNumber}`)).size).toBe(
        ownRows.length,
      );
    }
  });

  it("records warden roll calls and appends a later correction for the same learner", () => {
    expect(new Set(ROLL_CALLS.map((row) => row.kind))).toEqual(new Set(RollCallKindSchema.options));
    expect(new Set(ROLL_CALL_MARKS.map((row) => row.status))).toEqual(
      new Set(RollCallStatusSchema.options),
    );
    expect(ROLL_CALLS.filter((row) => row.deviceId === null)).toHaveLength(1);
    const clientIds = [...ROLL_CALLS, ...ROLL_CALL_MARKS].map((row) => row.clientId);
    expect(new Set(clientIds).size).toBe(clientIds.length);
    for (const call of ROLL_CALLS) {
      const block = blocks.get(call.blockId);
      expect(block).toMatchObject({ tenantId: call.tenantId, active: true });
      expect(block?.wardenStaffProfileIds).toContain(call.takenByStaffProfileId);
      expectStaff(call.takenByStaffProfileId, call.tenantId);
    }
    for (const mark of ROLL_CALL_MARKS) {
      const call = calls.get(mark.rollCallId);
      if (!call) throw new Error(`Missing roll call for ${mark.id}`);
      expect(mark.tenantId).toBe(call.tenantId);
      expectLearner(mark.learnerId, mark.tenantId);
      const elapsed = Date.parse(mark.at) - Date.parse(call.takenAt);
      expect(elapsed).toBeGreaterThanOrEqual(0);
      expect(elapsed).toBeLessThanOrEqual(30 * 60_000);
      const date = localDate(call.tenantId, call.takenAt);
      expect(
        BED_ALLOCATIONS.some(
          (row) =>
            row.tenantId === call.tenantId &&
            row.learnerId === mark.learnerId &&
            rooms.get(row.roomId)?.blockId === call.blockId &&
            row.fromDate <= date &&
            (row.toDate === null || date <= row.toDate),
        ),
        mark.id,
      ).toBe(true);
    }
    const absence = ROLL_CALL_MARKS.find((row) => row.id === IDS.ROLL_CALL_MARK.rv.absent);
    const correction = ROLL_CALL_MARKS.find((row) => row.id === IDS.ROLL_CALL_MARK.rv.correction);
    if (!absence || !correction) throw new Error("Expected both original and correcting marks");
    expect(absence.status).toBe("absent");
    expect(correction).toMatchObject({
      rollCallId: absence.rollCallId,
      learnerId: absence.learnerId,
      status: "present",
    });
    expect(Date.parse(correction.at)).toBeGreaterThan(Date.parse(absence.at));
    expect(ROLL_CALL_MARKS.indexOf(correction)).toBeGreaterThan(ROLL_CALL_MARKS.indexOf(absence));
    const markKeys = ROLL_CALL_MARKS.map((row) => `${row.rollCallId}:${row.learnerId}`);
    expect(new Set(markKeys).size).toBe(markKeys.length - 1);
  });

  it("covers every out-pass status and validates boarders, collectors and approvals", () => {
    expect(new Set(OUT_PASSES.map((row) => row.status))).toEqual(
      new Set(OutPassStatusSchema.options),
    );
    expect(new Set(OUT_PASSES.map((row) => row.collectorKind))).toEqual(
      new Set(CollectorKindSchema.options),
    );
    for (const pass of OUT_PASSES) {
      expectLearner(pass.learnerId, pass.tenantId);
      const date = localDate(pass.tenantId, pass.leaveAt);
      expect(
        activeAllocations.some(
          (row) =>
            row.tenantId === pass.tenantId &&
            row.learnerId === pass.learnerId &&
            row.fromDate <= date &&
            (row.toDate === null || date <= row.toDate),
        ),
      ).toBe(true);
      if (pass.collectorKind === "guardian" || pass.collectorKind === "authorised_person") {
        expect(REUNIFICATIONS).toContainEqual(
          expect.objectContaining({
            tenantId: pass.tenantId,
            learnerId: pass.learnerId,
            collectorKind: pass.collectorKind,
            collectorRefId: pass.collectorRefId,
          }),
        );
      }
      if (pass.collectorKind === "authorised_person") {
        const pickupId =
          pass.tenantId === TENANT.riverside
            ? AUTHORISED_PICKUP.riverside
            : AUTHORISED_PICKUP.northbridge;
        expect(pass.collectorRefId).toBe(pickupId);
      }
      if (pass.decidedByStaffProfileId) expectStaff(pass.decidedByStaffProfileId, pass.tenantId);
      if (pass.status !== "requested" && pass.status !== "rejected") {
        expect(pass.guardianApprovedAt).not.toBeNull();
        expect(Date.parse(pass.guardianApprovedAt ?? "")).toBeLessThan(
          Date.parse(pass.decidedAt ?? ""),
        );
      }
    }
  });

  it("links one mess subscription to each active allocation", () => {
    expect(MESS_SUBSCRIPTIONS).toHaveLength(activeAllocations.length);
    for (const allocation of activeAllocations) {
      const subscriptions = MESS_SUBSCRIPTIONS.filter(
        (row) => row.learnerId === allocation.learnerId,
      );
      expect(subscriptions).toHaveLength(1);
      expect(subscriptions[0]).toMatchObject({
        tenantId: allocation.tenantId,
        blockId: rooms.get(allocation.roomId)?.blockId,
      });
      expect(subscriptions[0]?.dietTags.length).toBeLessThanOrEqual(2);
    }
  });

  it("proposes free beds in the suggestion's block with warden decisions", () => {
    expect(new Set(ALLOCATION_SUGGESTIONS.map((row) => row.decision))).toEqual(
      new Set(AllocationDecisionSchema.options),
    );
    for (const row of ALLOCATION_SUGGESTIONS) {
      const block = blocks.get(row.blockId);
      expect(block).toMatchObject({ tenantId: row.tenantId, active: true });
      if (row.decidedByStaffProfileId && row.decidedAt) {
        expect(block?.wardenStaffProfileIds).toContain(row.decidedByStaffProfileId);
        expectStaff(row.decidedByStaffProfileId, row.tenantId);
        expect(Date.parse(row.decidedAt)).toBeGreaterThan(Date.parse(row.createdAt));
      }
      for (const proposal of row.proposals) {
        expectLearner(proposal.learnerId, row.tenantId);
        const room = rooms.get(proposal.roomId);
        expect(room).toMatchObject({ tenantId: row.tenantId, blockId: row.blockId, active: true });
        expect(proposal.bedNumber).toBeLessThanOrEqual(room?.beds ?? 0);
        expect(activeAllocations).not.toContainEqual(
          expect.objectContaining({ roomId: proposal.roomId, bedNumber: proposal.bedNumber }),
        );
      }
    }
  });

  it("keeps contact details out of all rows and learner names out of reasons", () => {
    const text = JSON.stringify(fixtureSets.map(([, rows]) => rows));
    expect(text).not.toMatch(/\d{8,}/);
    expect(text).not.toMatch(/\+\d[\d ()-]{5,}\d|"(?:\(\d{2,4}\)|\d{2,4})[ -]\d{3}[ -]\d{4}"/);
    expect(text).not.toMatch(/[^\s@"]+@[^\s@"]+\.[a-z]+/i);
    const reasons = [
      ...OUT_PASSES.map((row) => row.reason),
      ...BED_ALLOCATIONS.flatMap((row) => row.endedReason ?? []),
      ...ALLOCATION_SUGGESTIONS.flatMap((row) => row.reasons),
    ].join(" ");
    for (const learnerId of Object.values(LEARNER)) {
      expect(reasons).not.toContain(learnerId);
      expect(reasons).not.toMatch(new RegExp(`\\b${learnerId.split("-")[2]}\\b`, "i"));
    }
  });
});
