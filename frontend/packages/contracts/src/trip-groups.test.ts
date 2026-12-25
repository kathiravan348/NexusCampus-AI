import { describe, expect, it } from "vitest";
import {
  StudentLeaderSetupInputSchema,
  TripGroupsPlanInputSchema,
  TripPlacementInputSchema,
} from "./trip-groups";

describe("trip groups contracts", () => {
  it("validates bus/group plan and rejects out-of-bounds busIndex", () => {
    expect(
      TripGroupsPlanInputSchema.safeParse({
        tripVersion: 1,
        buses: [{ label: "Bus A", seats: 25 }],
        groups: [{ busIndex: 0, label: "Blue", staffProfileId: "rp-1" }],
      }).success,
    ).toBe(true);
    expect(
      TripGroupsPlanInputSchema.safeParse({
        tripVersion: 1,
        buses: [{ label: "Bus A", seats: 25 }],
        groups: [{ busIndex: 1, label: "Blue", staffProfileId: "rp-1" }],
      }).success,
    ).toBe(false);
  });

  it("requires a group for learner placements and pairs student leader fields", () => {
    expect(
      TripPlacementInputSchema.safeParse({
        tripVersion: 1,
        personKind: "learner",
        personRefId: "lrn-1",
        busId: "bus-1",
        groupId: null,
      }).success,
    ).toBe(false);
    expect(
      TripPlacementInputSchema.safeParse({
        tripVersion: 1,
        personKind: "staff",
        personRefId: "rp-1",
        busId: "bus-1",
        groupId: null,
      }).success,
    ).toBe(true);
    expect(
      StudentLeaderSetupInputSchema.safeParse({
        tripVersion: 1,
        learnerId: "lrn-1",
        minimumAge: null,
        active: true,
      }).success,
    ).toBe(false);
    expect(
      StudentLeaderSetupInputSchema.safeParse({
        tripVersion: 1,
        learnerId: "lrn-1",
        minimumAge: 15,
        active: true,
      }).success,
    ).toBe(true);
  });
});
