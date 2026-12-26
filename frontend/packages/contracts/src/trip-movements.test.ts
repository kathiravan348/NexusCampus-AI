import { describe, expect, it } from "vitest";
import {
  MissingSettingInputSchema,
  TripMissingActionInputSchema,
  TripMissingEscalateInputSchema,
  TripMovementInputSchema,
  TripMovementsViewSchema,
} from "./trip-movements";

describe("trip-movements contracts", () => {
  it("validates movement inputs and rejects diagnosis/extra fields", () => {
    const base = {
      tripId: "trip-1",
      tripVersion: 1,
      checkpointId: "cp-1",
      personKind: "learner" as const,
      personRefId: "lrn-1",
      recordedAt: "2026-12-12T10:00:00Z",
      clientId: "11111111-1111-4111-8111-111111111111",
      deviceId: "dev-1",
    };

    expect(
      TripMovementInputSchema.safeParse({
        ...base,
        kind: "hospital",
        accompanyingStaffProfileId: "rp-staff-1",
      }).success,
    ).toBe(true);

    // No free text or diagnosis allowed on hospital movements.
    expect(
      TripMovementInputSchema.safeParse({
        ...base,
        kind: "hospital",
        accompanyingStaffProfileId: "rp-staff-1",
        diagnosis: "sprain",
      }).success,
    ).toBe(false);

    expect(
      TripMovementInputSchema.safeParse({
        ...base,
        kind: "handed_over",
        collectorKind: "guardian",
        collectorRefId: "per-1",
        verification: "photo_id",
      }).success,
    ).toBe(true);

    expect(
      TripMovementInputSchema.safeParse({
        ...base,
        kind: "handed_over",
        collectorKind: "self",
        collectorRefId: null,
        verification: "self_confirmed",
      }).success,
    ).toBe(true);

    expect(
      TripMovementInputSchema.safeParse({
        ...base,
        kind: "handed_over",
        collectorKind: "guardian",
        verification: "photo_id",
      }).success,
    ).toBe(false);
  });

  it("validates missing timer bounds, actions, escalation and view", () => {
    expect(MissingSettingInputSchema.safeParse({ missingAlertMinutes: 15 }).success).toBe(true);
    expect(MissingSettingInputSchema.safeParse({ missingAlertMinutes: 4 }).success).toBe(false);
    expect(MissingSettingInputSchema.safeParse({ missingAlertMinutes: 121 }).success).toBe(false);

    expect(
      TripMissingActionInputSchema.safeParse({
        kind: "closed_found",
        at: "2026-12-12T10:15:00Z",
        checkpointId: "cp-1",
        clientId: "22222222-2222-4222-8222-222222222222",
        deviceId: "dev-1",
      }).success,
    ).toBe(true);
    expect(
      TripMissingActionInputSchema.safeParse({
        kind: "closed_found",
        at: "2026-12-12T10:15:00Z",
        clientId: "22222222-2222-4222-8222-222222222222",
      }).success,
    ).toBe(false);

    expect(
      TripMissingEscalateInputSchema.safeParse({
        confirmedTwice: false,
        clientId: "33333333-3333-4333-8333-333333333333",
      }).success,
    ).toBe(false);

    expect(
      TripMovementsViewSchema.safeParse({
        tripId: "trip-1",
        tripVersion: 1,
        tripStatus: "running",
        canManage: true,
        canRecord: true,
        isLeader: true,
        missingAlertMinutes: 15,
        steps: ["recount_immediate_area"],
        staffCallList: [
          { staffProfileId: "rp-1", name: "Lead Staff", role: "leader", phone: "+447700900001" },
        ],
        canStartEmergency: false,
        activeEmergencyEventId: null,
        learners: [{ learnerId: "lrn-1", isMinor: true }],
        allowedCollectors: [],
        movements: [],
        missingCases: [],
      }).success,
    ).toBe(true);
  });
});
