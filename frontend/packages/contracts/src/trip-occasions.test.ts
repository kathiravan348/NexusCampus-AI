import { describe, expect, it } from "vitest";
import {
  DayAwaySchema,
  TripInputSchema,
  TripOccasionPrefillSchema,
  TripOccasionSyncSchema,
  TripSchema,
} from "./index";

describe("trip-occasions contracts (NEX-836)", () => {
  it("accepts optional occasion fields on Trip (D96) and enforces source link pairing", () => {
    const base = {
      id: "trp-1",
      tenantId: "ten-1",
      campusId: "cmp-1",
      title: "Science Fair",
      leaderStaffProfileId: "stf-1",
      staffStaffProfileIds: [],
      learnerIds: ["lrn-1"],
      currentVersion: 1,
      status: "planning" as const,
      createdAt: "2026-12-01T08:00:00Z",
      updatedAt: "2026-12-01T08:00:00Z",
    };
    expect(TripSchema.parse(base).occasionKind).toBeUndefined();
    expect(
      TripSchema.parse({ ...base, occasionKind: "camp", sourceRefId: null }).occasionKind,
    ).toBe("camp");
    expect(
      TripSchema.parse({ ...base, occasionKind: "event", sourceRefId: "evt-1" }).sourceRefId,
    ).toBe("evt-1");
    expect(
      TripSchema.safeParse({ ...base, occasionKind: "camp", sourceRefId: "evt-1" }).success,
    ).toBe(false);
    expect(
      TripInputSchema.safeParse({
        campusId: "cmp-1",
        title: "Match",
        leaderStaffProfileId: "stf-1",
        staffStaffProfileIds: [],
        learnerIds: ["lrn-1"],
        occasionKind: "match",
        sourceRefId: null,
      }).success,
    ).toBe(false);
  });

  it("validates prefill, sync and privacy-minimal DayAway schemas", () => {
    const prefill = TripOccasionPrefillSchema.parse({
      occasionKind: "event",
      sourceRefId: "evt-1",
      sourceTitle: "Regional Fair",
      sourceStatus: "published",
      sourceCancelled: false,
      campusId: "cmp-1",
      suggestedTitle: "Regional Fair",
      suggestedDestination: "City Hall",
      suggestedDepartsAt: "2026-12-20T09:00:00Z",
      suggestedReturnsAt: "2026-12-20T15:00:00Z",
      learnerIds: ["lrn-1"],
      learners: [{ learnerId: "lrn-1", name: "Mia" }],
    });
    expect(prefill.occasionKind).toBe("event");

    const sync = TripOccasionSyncSchema.parse({
      tripId: "trp-1",
      occasionKind: "event",
      sourceRefId: "evt-1",
      sourceAvailable: true,
      sourceTitle: "Regional Fair",
      sourceStatus: "cancelled",
      sourceCancelled: true,
      addedLearners: [{ learnerId: "lrn-2", name: "Liam" }],
      removedLearners: [],
      canApply: true,
    });
    expect(sync.sourceCancelled).toBe(true);

    const away = DayAwaySchema.parse({ learnerId: "lrn-1", suggestedStatus: "excused" });
    expect(away.suggestedStatus).toBe("excused");
    expect(
      DayAwaySchema.safeParse({
        learnerId: "lrn-1",
        suggestedStatus: "excused",
        destination: "Hidden",
      }).success,
    ).toBe(false);
  });
});
