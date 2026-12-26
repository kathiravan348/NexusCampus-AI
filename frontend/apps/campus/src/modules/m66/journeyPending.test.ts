import type {
  JourneyClearanceInput,
  JourneyMarkInput,
  JourneyView,
  TripMovementInput,
} from "@nexus/contracts";
import { describe, expect, it } from "vitest";
import { personKey, withPendingJourney } from "./journeyPending";

const people = (["a", "b"] as const).map((refId) => ({
  kind: "learner" as const,
  refId,
  name: refId,
  roleLabel: null,
  status: "unmarked" as const,
  recordedAt: null,
  recordedByStaffProfileId: null,
  recordedByName: null,
}));
const view: JourneyView = {
  tripId: "trip",
  tripTitle: "Camp",
  tripStatus: "running",
  tripVersion: 2,
  leaderStaffProfileId: "lead",
  canPlan: false,
  canRecord: true,
  isLeader: false,
  planLocked: false,
  participants: people.map(({ kind, refId, name, roleLabel }) => ({
    kind,
    refId,
    name,
    roleLabel,
  })),
  checkpoints: [
    {
      id: "cp",
      position: 0,
      kind: "departure",
      name: "Leave",
      place: "Gate",
      plannedAt: null,
      expectedCount: 2,
      confirmedCount: 0,
      missingCount: 2,
      people,
      cleared: false,
      clearance: null,
    },
  ],
};
const mark = (personRefId: string, over: Partial<JourneyMarkInput> = {}): JourneyMarkInput => ({
  tripId: "trip",
  tripVersion: 2,
  checkpointId: "cp",
  personKind: "learner",
  personRefId,
  status: "present",
  recordedAt: "2026-12-25T08:00:00.000Z",
  clientId: "00000000-0000-4000-8000-000000000001",
  deviceId: "dev",
  ...over,
});
const clearance = (over: Partial<JourneyClearanceInput> = {}): JourneyClearanceInput => ({
  tripId: "trip",
  tripVersion: 2,
  checkpointId: "cp",
  clearedAt: "2026-12-25T08:05:00.000Z",
  exceptedPeople: [],
  reason: null,
  clientId: "00000000-0000-4000-8000-000000000002",
  deviceId: "dev",
  ...over,
});
const move = (kind: TripMovementInput["kind"], personRefId = "a"): TripMovementInput => ({
  tripId: "trip",
  tripVersion: 2,
  checkpointId: "cp",
  personKind: "learner",
  personRefId,
  kind,
  recordedAt: "2026-12-25T08:03:00.000Z",
  clientId: "00000000-0000-4000-8000-000000000003",
  deviceId: "dev",
});
const only = (
  marks: JourneyMarkInput[],
  clearances: JourneyClearanceInput[] = [],
  movements: TripMovementInput[] = [],
) => {
  const result = withPendingJourney(view, { marks, clearances, movements });
  return { cp: result.view.checkpoints[0]!, waiting: result.waiting };
};

describe("withPendingJourney", () => {
  it("counts waiting marks and a waiting clearance on this device", () => {
    const marked = only([mark("a"), mark("b")]);
    expect([marked.cp.confirmedCount, marked.cp.missingCount, marked.cp.cleared]).toEqual([
      2,
      0,
      false,
    ]);
    expect(marked.waiting.has(personKey("cp", "learner", "a"))).toBe(true);
    const cleared = only([mark("a"), mark("b")], [clearance()]);
    expect(cleared.cp.cleared).toBe(true);
    expect(cleared.waiting.has("cp")).toBe(true);
  });

  it("adds waiting marks to the bus, group and unplaced counts", () => {
    const counts = { expectedCount: 1, confirmedCount: 0, missingCount: 1 };
    const buses: JourneyView = {
      ...view,
      checkpoints: view.checkpoints.map((cp) => ({
        ...cp,
        people: cp.people.map((p) => (p.refId === "a" ? { ...p, busId: "b1", groupId: "g1" } : p)),
        busCounts: [{ busId: "b1", label: "Bus", ...counts }],
        groupCounts: [{ groupId: "g1", busId: "b1", label: "Oak", staffName: "Lee", ...counts }],
        unplacedCount: counts,
      })),
    };
    const cp = withPendingJourney(buses, { marks: [mark("a")], clearances: [], movements: [] }).view
      .checkpoints[0]!;
    expect(cp.busCounts?.[0]?.confirmedCount).toBe(1);
    expect(cp.groupCounts?.[0]?.missingCount).toBe(0);
    expect(cp.unplacedCount).toEqual(counts);
  });

  it("lets a later missing mark undo a clearance, unless the person was named", () => {
    const late = mark("b", { status: "missing", recordedAt: "2026-12-25T08:06:00.000Z" });
    expect(only([mark("a"), mark("b"), late], [clearance()]).cp.cleared).toBe(false);
    const named = clearance({ exceptedPeople: [{ kind: "learner", refId: "b" }], reason: "Ill" });
    expect(only([mark("a"), late], [named]).cp.cleared).toBe(true);
  });

  it("ignores writes of another version and marks older than the server's", () => {
    expect(only([mark("a", { tripVersion: 1 })]).cp.confirmedCount).toBe(0);
    const server: JourneyView = {
      ...view,
      checkpoints: view.checkpoints.map((cp) => ({
        ...cp,
        people: cp.people.map((p) => ({
          ...p,
          status: "missing",
          recordedAt: "2026-12-25T09:00:00.000Z",
        })),
      })),
    };
    const { view: merged, waiting } = withPendingJourney(server, {
      marks: [mark("a")],
      clearances: [],
      movements: [],
    });
    expect(merged.checkpoints[0]!.confirmedCount).toBe(0);
    expect(waiting.size).toBe(0);
  });

  it("moves people in and out of the counts for movements waiting on this device", () => {
    const names = (r: ReturnType<typeof only>) => r.cp.people.map((p) => p.refId);
    expect(names(only([], [], [move("not_travelling")]))).toEqual(["b"]);
    expect(only([mark("b")], [clearance()], [move("not_travelling")]).cp.cleared).toBe(true);
    // Counted here first, then taken home: this count keeps the learner.
    expect(names(only([mark("a")], [], [move("handed_over")]))).toEqual(["a", "b"]);
    const without: JourneyView = {
      ...view,
      checkpoints: view.checkpoints.map((cp) => ({
        ...cp,
        expectedCount: 1,
        people: cp.people.filter((p) => p.refId === "b"),
      })),
    };
    const joined = withPendingJourney(without, {
      marks: [mark("a", { recordedAt: "2026-12-25T08:04:00.000Z" })],
      clearances: [],
      movements: [move("joined")],
    }).view.checkpoints[0]!;
    expect([joined.expectedCount, joined.confirmedCount]).toEqual([2, 1]);
  });
});
