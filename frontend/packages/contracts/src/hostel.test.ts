import { describe, expect, it } from "vitest";
import {
  AllocationSuggestionSchema,
  BedAllocationInputSchema,
  RollCallInputSchema,
  OutPassRequestInputSchema,
  BedAllocationSchema,
  HostelBlockSchema,
  HostelRoomSchema,
  MessSubscriptionSchema,
  OutPassSchema,
  RollCallMarkSchema,
  RollCallSchema,
  type AllocationSuggestion,
  type BedAllocation,
  type OutPass,
  type RollCallMark,
} from "./hostel";

type Schema = { parse: (v: unknown) => unknown; safeParse: (v: unknown) => { success: boolean } };

const block = {
  id: "hb-1",
  tenantId: "ten-rv",
  campusId: "cmp-1",
  name: "Elm House",
  gender: "female",
  wardenStaffProfileIds: ["sp-w1", "sp-w2"],
  active: true,
};

const room = {
  id: "hr-1",
  tenantId: "ten-rv",
  blockId: "hb-1",
  number: "G-04",
  floor: 0,
  beds: 4,
  accessible: true,
  active: true,
};

const allocation: BedAllocation = {
  id: "ba-1",
  tenantId: "ten-rv",
  roomId: "hr-1",
  bedNumber: 2,
  learnerId: "lrn-1",
  fromDate: "2026-09-01",
  toDate: null,
  status: "active",
  endedReason: null,
  allocatedByStaffProfileId: "sp-w1",
  createdAt: "2026-08-20T09:00:00Z",
};

const rollCall = {
  id: "rc-1",
  tenantId: "ten-rv",
  blockId: "hb-1",
  kind: "night",
  takenAt: "2026-12-18T21:30:00Z",
  takenByStaffProfileId: "sp-w1",
  clientId: "d7e8f90a-1b2c-4d47-8859-c4d5e6f70819",
  deviceId: "dev-warden",
};

const present: RollCallMark = {
  id: "rm-1",
  tenantId: "ten-rv",
  rollCallId: "rc-1",
  learnerId: "lrn-1",
  status: "present",
  at: "2026-12-18T21:31:00Z",
  clientId: "e8f90a1b-2c3d-4e58-996a-d5e6f708192a",
  deviceId: "dev-warden",
};

const approved: OutPass = {
  id: "op-1",
  tenantId: "ten-rv",
  learnerId: "lrn-1",
  reason: "Weekend at home",
  leaveAt: "2026-12-19T09:00:00Z",
  returnBy: "2026-12-20T18:00:00Z",
  collectorKind: "guardian",
  collectorRefId: "gdn-1",
  status: "approved",
  guardianApprovedAt: "2026-12-17T18:00:00Z",
  decidedByStaffProfileId: "sp-w1",
  decidedAt: "2026-12-17T19:00:00Z",
  leftAt: null,
  returnedAt: null,
  createdAt: "2026-12-17T17:00:00Z",
  updatedAt: "2026-12-17T19:00:00Z",
};
const out: OutPass = { ...approved, id: "op-2", status: "out", leftAt: "2026-12-19T09:10:00Z" };
const returned: OutPass = {
  ...out,
  id: "op-3",
  status: "returned",
  returnedAt: "2026-12-20T17:00:00Z",
};

const suggestion: AllocationSuggestion = {
  id: "as-1",
  tenantId: "ten-rv",
  blockId: "hb-1",
  aiGenerated: true,
  proposals: [
    { learnerId: "lrn-1", roomId: "hr-1", bedNumber: 1 },
    { learnerId: "lrn-2", roomId: "hr-1", bedNumber: 2 },
  ],
  reasons: ["Same year group; the room is accessible and one learner asked for step-free access"],
  decision: "pending",
  decidedByStaffProfileId: null,
  decidedAt: null,
  createdAt: "2026-08-15T09:00:00Z",
};

describe("hostel contracts accept the M53 records", () => {
  it.each<[string, Schema, unknown]>([
    ["a girls' block with two wardens", HostelBlockSchema, block],
    ["a 4-bed accessible room", HostelRoomSchema, room],
    ["an active allocation", BedAllocationSchema, allocation],
    [
      "an ended allocation",
      BedAllocationSchema,
      {
        ...allocation,
        id: "ba-2",
        status: "ended",
        toDate: "2026-12-12",
        endedReason: "Moved to day school",
      },
    ],
    ["a night roll call", RollCallSchema, rollCall],
    ["a present mark", RollCallMarkSchema, present],
    [
      "an on-leave mark",
      RollCallMarkSchema,
      { ...present, id: "rm-2", learnerId: "lrn-2", status: "on_leave" },
    ],
    ["an approved weekend pass", OutPassSchema, approved],
    ["a pass in use", OutPassSchema, out],
    ["a returned pass", OutPassSchema, returned],
    [
      "a vegetarian lunch and dinner mess plan",
      MessSubscriptionSchema,
      {
        id: "ms-1",
        tenantId: "ten-rv",
        learnerId: "lrn-1",
        blockId: "hb-1",
        services: ["lunch", "dinner"],
        fromDate: "2026-09-01",
        toDate: "2026-12-18",
        dietTags: ["vegetarian"],
      },
    ],
    ["a pending suggestion", AllocationSuggestionSchema, suggestion],
  ])("accepts %s", (_label, schema, value) => {
    expect(schema.parse(value)).toEqual(value);
  });
});

describe("hostel contracts reject unsafe records", () => {
  it.each<[string, Schema, Record<string, unknown>]>([
    ["extra keys", HostelBlockSchema, { ...block, capacity: 80 }],
    [
      "duplicate wardens",
      HostelBlockSchema,
      { ...block, wardenStaffProfileIds: ["sp-w1", "sp-w1"] },
    ],
    ["0 beds", HostelRoomSchema, { ...room, beds: 0 }],
    ["ended without reason", BedAllocationSchema, { ...allocation, status: "ended" }],
    ["a non-uuid clientId", RollCallSchema, { ...rollCall, clientId: "local-1" }],
    ["a mark with a note", RollCallMarkSchema, { ...present, note: "fever" }],
    ["returnBy 31 days on", OutPassSchema, { ...approved, returnBy: "2027-01-19T09:00:01Z" }],
    ["returned without returnedAt", OutPassSchema, { ...returned, returnedAt: null }],
    ["out without leftAt", OutPassSchema, { ...out, leftAt: null }],
    [
      "an approved pass without decider",
      OutPassSchema,
      { ...approved, decidedByStaffProfileId: null },
    ],
    [
      "a guardian pass without collectorRefId",
      OutPassSchema,
      { ...approved, collectorRefId: null },
    ],
    [
      "two proposals for one bed",
      AllocationSuggestionSchema,
      {
        ...suggestion,
        proposals: [suggestion.proposals[0], { ...suggestion.proposals[1]!, bedNumber: 1 }],
      },
    ],
    [
      "two proposals for one learner",
      AllocationSuggestionSchema,
      {
        ...suggestion,
        proposals: [suggestion.proposals[0], { ...suggestion.proposals[1]!, learnerId: "lrn-1" }],
      },
    ],
    ["aiGenerated false", AllocationSuggestionSchema, { ...suggestion, aiGenerated: false }],
  ])("rejects %s", (_label, schema, value) => {
    expect(schema.safeParse(value).success).toBe(false);
  });
});

describe("hostel write inputs", () => {
  it("requires device identity and rejects server-owned fields", () => {
    const { blockId, kind, takenAt, clientId, deviceId } = rollCall;
    const body = { blockId, kind, takenAt, clientId, deviceId };
    expect(RollCallInputSchema.safeParse(body).success).toBe(true);
    expect(RollCallInputSchema.safeParse({ ...body, deviceId: null }).success).toBe(false);
    expect(RollCallInputSchema.safeParse(rollCall).success).toBe(false);
  });

  it("rejects reversed allocation dates and pass windows", () => {
    expect(
      BedAllocationInputSchema.safeParse({
        roomId: allocation.roomId,
        learnerId: allocation.learnerId,
        bedNumber: 1,
        fromDate: "2026-12-02",
        toDate: "2026-12-01",
      }).success,
    ).toBe(false);
    expect(
      OutPassRequestInputSchema.safeParse({
        learnerId: approved.learnerId,
        reason: approved.reason,
        leaveAt: approved.returnBy,
        returnBy: approved.leaveAt,
        collectorKind: approved.collectorKind,
        collectorRefId: approved.collectorRefId,
      }).success,
    ).toBe(false);
  });
});
