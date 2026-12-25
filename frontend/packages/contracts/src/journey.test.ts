import { describe, expect, it } from "vitest";
import {
  JourneyClearanceInputSchema,
  JourneyMarkInputSchema,
  JourneyPlanInputSchema,
  JourneyViewSchema,
} from "./journey";

describe("journey contracts", () => {
  const validPlan = {
    tripVersion: 1,
    checkpoints: [
      {
        kind: "departure",
        name: "Leave school",
        place: "Main gate",
        plannedAt: "2026-12-20T07:00:00Z",
      },
      {
        kind: "return",
        name: "Back at school",
        place: "Main gate",
        plannedAt: "2026-12-20T15:00:00Z",
      },
    ],
    helpers: [{ name: "Asha Nair", roleLabel: "Parent helper" }],
  };

  it("accepts a valid journey plan and rejects coordinates or reversed times", () => {
    expect(JourneyPlanInputSchema.safeParse(validPlan).success).toBe(true);
    expect(
      JourneyPlanInputSchema.safeParse({
        ...validPlan,
        checkpoints: [{ ...validPlan.checkpoints[0], lat: 12.9, lng: 77.5 }],
      }).success,
    ).toBe(false);
    expect(
      JourneyPlanInputSchema.safeParse({
        ...validPlan,
        checkpoints: [validPlan.checkpoints[1], validPlan.checkpoints[0]],
      }).success,
    ).toBe(false);
  });

  it("rejects coordinates on marks and enforces reason iff exceptedPeople on clearances", () => {
    const mark = {
      tripId: "trip-1",
      tripVersion: 1,
      checkpointId: "cp-1",
      personKind: "learner",
      personRefId: "lrn-1",
      status: "present",
      recordedAt: "2026-12-20T07:05:00Z",
      clientId: "11111111-1111-4111-8111-111111111111",
      deviceId: "dev-1",
    };
    expect(JourneyMarkInputSchema.safeParse(mark).success).toBe(true);
    expect(JourneyMarkInputSchema.safeParse({ ...mark, latitude: 12.9 }).success).toBe(false);

    const clearance = {
      tripId: "trip-1",
      tripVersion: 1,
      checkpointId: "cp-1",
      clearedAt: "2026-12-20T07:06:00Z",
      exceptedPeople: [],
      reason: null,
      clientId: "22222222-2222-4222-8222-222222222222",
      deviceId: "dev-1",
    };
    expect(JourneyClearanceInputSchema.safeParse(clearance).success).toBe(true);
    expect(
      JourneyClearanceInputSchema.safeParse({
        ...clearance,
        exceptedPeople: [{ kind: "learner", refId: "lrn-1" }],
      }).success,
    ).toBe(false);
    expect(
      JourneyClearanceInputSchema.safeParse({
        ...clearance,
        exceptedPeople: [{ kind: "learner", refId: "lrn-1" }],
        reason: "Stayed with parent",
      }).success,
    ).toBe(true);
  });

  it("parses a valid journey view", () => {
    expect(
      JourneyViewSchema.safeParse({
        tripId: "trip-1",
        tripTitle: "Museum",
        tripStatus: "confirmed",
        tripVersion: 1,
        leaderStaffProfileId: "rp-1",
        canPlan: true,
        canRecord: true,
        isLeader: true,
        planLocked: false,
        participants: [{ kind: "learner", refId: "lrn-1", name: "Mia", roleLabel: null }],
        checkpoints: [],
      }).success,
    ).toBe(true);
  });
});
