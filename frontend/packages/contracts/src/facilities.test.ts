import { describe, expect, it } from "vitest";
import {
  FacilityBookingDecisionInputSchema,
  FacilityBookingInputSchema,
  MaintenanceTicketInputSchema,
  MaintenanceTicketStatusInputSchema,
  MaintenanceTriageDecisionInputSchema,
} from "./facilities-inputs";
import {
  FacilityBookingSchema,
  MaintenanceAiTriageSchema,
  MaintenancePlanSchema,
  MaintenanceTicketSchema,
} from "./facilities";

const bookingBase = {
  id: "fb-1",
  tenantId: "t-1",
  roomId: "room-101",
  bookedByPersonId: "per-1",
  purpose: "Parent orientation meeting",
  startsAt: "2026-09-10T09:00:00Z",
  endsAt: "2026-09-10T11:00:00Z",
  attendees: 40,
  status: "requested" as const,
  decidedByStaffProfileId: null,
  decidedAt: null,
  rejectionNote: null,
  createdAt: "2026-09-01T08:00:00Z",
  updatedAt: "2026-09-01T08:00:00Z",
};

const ticketInput = {
  clientId: "550e8400-e29b-41d4-a716-446655440000",
  roomId: "room-101" as string | null,
  assetId: null as string | null,
  locationText: null as string | null,
  category: "electrical" as const,
  priority: "high" as const,
  description: "Projector power socket sparks when switched on.",
  reportedAt: "2026-09-10T07:30:00Z",
};

const ticketBase = {
  ...ticketInput,
  id: "mt-1",
  tenantId: "t-1",
  institutionId: "inst-1",
  photoFileIds: ["file-1", "file-2"],
  reportedByPersonId: "per-1",
  status: "open" as const,
  assignedToStaffProfileId: null as string | null,
  resolvedAt: null as string | null,
  resolutionNote: null as string | null,
  createdAt: "2026-09-10T07:35:00Z",
  updatedAt: "2026-09-10T07:35:00Z",
};

const planBase = {
  id: "mp-1",
  tenantId: "t-1",
  assetId: "asset-1" as string | null,
  roomId: null as string | null,
  title: "Quarterly HVAC filter service",
  everyDays: 90,
  nextDueOn: "2026-12-01",
  lastDoneOn: "2026-09-02" as string | null,
  assignedToStaffProfileId: "staff-1" as string | null,
  active: true,
  createdAt: "2026-09-01T08:00:00Z",
  updatedAt: "2026-09-02T08:00:00Z",
};

const triageBase = {
  id: "mtri-1",
  tenantId: "t-1",
  ticketId: "mt-1",
  aiGenerated: true as const,
  suggestedCategory: "electrical" as const,
  suggestedPriority: "urgent" as const,
  reasons: ["Description mentions sparks from a wall socket"],
  createdAt: "2026-09-10T07:36:00Z",
  decision: "pending" as const,
  finalCategory: null,
  finalPriority: null,
  decidedByStaffProfileId: null,
  decidedAt: null,
};

it("validates strict write inputs using the same values as stored facilities records", () => {
  const { roomId, purpose, startsAt, endsAt, attendees } = bookingBase;
  const booking = { roomId, purpose, startsAt, endsAt, attendees };
  for (const [schema, valid, invalid] of [
    [FacilityBookingInputSchema, booking, { ...booking, endsAt: startsAt }],
    [FacilityBookingDecisionInputSchema, { decision: "confirmed" }, { decision: "rejected" }],
    [MaintenanceTicketInputSchema, ticketInput, { ...ticketInput, roomId: null }],
    [MaintenanceTicketStatusInputSchema, { status: "closed" }, { status: "assigned" }],
    [MaintenanceTriageDecisionInputSchema, { decision: "accepted" }, { decision: "edited" }],
  ] as const) {
    expect(schema.safeParse(valid).success).toBe(true);
    expect(schema.safeParse(invalid).success).toBe(false);
    expect(schema.safeParse({ ...valid, tenantId: "server-owned" }).success).toBe(false);
  }
});

describe("FacilityBookingSchema", () => {
  it("accepts every status and the 14-day maximum window", () => {
    const decision = { decidedByStaffProfileId: "staff-1", decidedAt: "2026-09-02T08:00:00Z" };
    const valid = [
      bookingBase,
      {
        ...bookingBase,
        ...decision,
        attendees: null,
        endsAt: "2026-09-24T09:00:00Z",
        status: "confirmed",
      },
      { ...bookingBase, ...decision, status: "rejected", rejectionNote: "Hall reserved for exams" },
      { ...bookingBase, status: "cancelled" },
    ];
    for (const input of valid) {
      expect(FacilityBookingSchema.parse(input).status).toBe(input.status);
    }
  });

  it("rejects bad windows, missing decision or note, extra keys and reversed timestamps", () => {
    const decision = { decidedByStaffProfileId: "staff-1", decidedAt: "2026-09-02T08:00:00Z" };
    const invalid = [
      { ...bookingBase, extra: true },
      { ...bookingBase, endsAt: bookingBase.startsAt },
      { ...bookingBase, endsAt: "2026-09-10T08:59:59Z" },
      { ...bookingBase, endsAt: "2026-09-24T09:00:01Z" },
      {
        ...bookingBase,
        startsAt: "2026-09-10T09:00:00.000001Z",
        endsAt: "2026-09-24T09:00:00.000002Z",
      },
      { ...bookingBase, ...decision, status: "rejected", rejectionNote: null },
      { ...bookingBase, ...decision, status: "confirmed", rejectionNote: "Unexpected note" },
      { ...bookingBase, status: "confirmed" },
      { ...bookingBase, status: "cancelled", decidedByStaffProfileId: "staff-1" },
      { ...bookingBase, attendees: 0 },
      { ...bookingBase, updatedAt: "2026-09-01T07:59:59Z" },
    ];
    for (const input of invalid) {
      expect(FacilityBookingSchema.safeParse(input).success).toBe(false);
    }
  });
});

describe("MaintenanceTicketSchema", () => {
  it("accepts every status across room, asset and location-only targets", () => {
    const resolved = {
      assignedToStaffProfileId: "staff-2",
      resolvedAt: "2026-09-10T10:00:00Z",
      resolutionNote: "Replaced damaged wall socket and tested load.",
    };
    const valid = [
      ticketBase,
      {
        ...ticketBase,
        roomId: null,
        assetId: "asset-42",
        status: "assigned",
        assignedToStaffProfileId: "staff-2",
      },
      {
        ...ticketBase,
        roomId: null,
        locationText: "North courtyard main gate",
        photoFileIds: ["f-1", "f-2", "f-3", "f-4", "f-5"],
        status: "in_progress",
        assignedToStaffProfileId: "staff-2",
      },
      { ...ticketBase, status: "on_hold", assignedToStaffProfileId: null },
      { ...ticketBase, status: "on_hold", assignedToStaffProfileId: "staff-2" },
      { ...ticketBase, ...resolved, status: "resolved" },
      { ...ticketBase, ...resolved, status: "closed" },
    ];
    for (const input of valid) {
      expect(MaintenanceTicketSchema.parse(input).status).toBe(input.status);
    }
  });

  it("rejects missing place, bad clientId, photo issues, workflow gaps and reversed timestamps", () => {
    const resolvedBase = {
      ...ticketBase,
      status: "resolved" as const,
      assignedToStaffProfileId: "staff-2",
      resolvedAt: "2026-09-10T10:00:00Z",
      resolutionNote: "Fixed.",
    };
    const invalid = [
      { ...ticketBase, extra: true },
      { ...ticketBase, roomId: null, assetId: null, locationText: null },
      { ...ticketBase, roomId: null, assetId: null, locationText: "   " },
      { ...ticketBase, clientId: "not-a-uuid" },
      { ...ticketBase, photoFileIds: ["f1", "f2", "f3", "f4", "f5", "f6"] },
      { ...ticketBase, photoFileIds: ["f1", "f1"] },
      { ...ticketBase, status: "assigned", assignedToStaffProfileId: null },
      { ...ticketBase, status: "in_progress", assignedToStaffProfileId: null },
      { ...resolvedBase, assignedToStaffProfileId: null },
      { ...resolvedBase, status: "closed", assignedToStaffProfileId: null },
      { ...resolvedBase, resolutionNote: null },
      { ...resolvedBase, status: "closed", resolutionNote: null },
      { ...resolvedBase, resolvedAt: null },
      { ...resolvedBase, resolvedAt: "2026-09-10T07:29:59Z" },
      { ...ticketBase, resolvedAt: "2026-09-10T08:00:00Z" },
      { ...ticketBase, resolutionNote: "Premature note" },
      { ...ticketBase, createdAt: "2026-09-10T07:29:59Z" },
      { ...ticketBase, updatedAt: "2026-09-10T07:34:59Z" },
    ];
    for (const input of invalid) {
      expect(MaintenanceTicketSchema.safeParse(input).success).toBe(false);
    }
  });
});

describe("MaintenancePlanSchema", () => {
  it("accepts an asset plan and a room plan", () => {
    expect(MaintenancePlanSchema.parse(planBase).assetId).toBe("asset-1");
    expect(
      MaintenancePlanSchema.parse({
        ...planBase,
        assetId: null,
        roomId: "room-202",
        lastDoneOn: null,
        assignedToStaffProfileId: null,
      }).roomId,
    ).toBe("room-202");
    expect(
      MaintenancePlanSchema.parse({ ...planBase, lastDoneOn: planBase.nextDueOn }).lastDoneOn,
    ).toBe(planBase.nextDueOn);
  });

  it("rejects both or neither target, bad dates, out-of-range cadence and extra keys", () => {
    const invalid = [
      { ...planBase, extra: true },
      { ...planBase, assetId: "asset-1", roomId: "room-1" },
      { ...planBase, assetId: null, roomId: null },
      { ...planBase, lastDoneOn: "2026-12-02" },
      { ...planBase, everyDays: 0 },
      { ...planBase, everyDays: 1096 },
      { ...planBase, updatedAt: "2026-09-01T07:59:59Z" },
    ];
    for (const input of invalid) {
      expect(MaintenancePlanSchema.safeParse(input).success).toBe(false);
    }
  });
});

describe("MaintenanceAiTriageSchema", () => {
  it("accepts pending, accepted, edited and rejected triage decisions", () => {
    const decided = { decidedByStaffProfileId: "staff-3", decidedAt: "2026-09-10T07:40:00Z" };
    const valid = [
      triageBase,
      { ...triageBase, ...decided, decision: "accepted" },
      {
        ...triageBase,
        ...decided,
        decision: "edited",
        finalCategory: "it",
        finalPriority: "high",
      },
      { ...triageBase, ...decided, decision: "rejected" },
    ];
    for (const input of valid) {
      expect(MaintenanceAiTriageSchema.parse(input).decision).toBe(input.decision);
    }
  });

  it("rejects missing final values, missing decider, bad reasons, bad timestamps and extra keys", () => {
    const decided = { decidedByStaffProfileId: "staff-3", decidedAt: "2026-09-10T07:40:00Z" };
    const editedBase = {
      ...triageBase,
      ...decided,
      decision: "edited" as const,
      finalCategory: "it" as const,
      finalPriority: "high" as const,
    };
    const invalid = [
      { ...triageBase, extra: true },
      { ...triageBase, aiGenerated: false },
      { ...triageBase, reasons: [] },
      { ...triageBase, reasons: ["1", "2", "3", "4", "5", "6"] },
      { ...triageBase, reasons: ["   "] },
      { ...editedBase, finalCategory: null },
      { ...editedBase, finalPriority: null },
      { ...triageBase, ...decided, decision: "accepted", finalCategory: "electrical" },
      { ...triageBase, decision: "accepted", decidedAt: "2026-09-10T07:40:00Z" },
      { ...triageBase, decision: "accepted", decidedByStaffProfileId: "staff-3" },
      { ...triageBase, decidedByStaffProfileId: "staff-3" },
      { ...triageBase, decidedAt: "2026-09-10T07:40:00Z" },
      { ...triageBase, ...decided, decision: "rejected", decidedAt: "2026-09-10T07:35:59Z" },
    ];
    for (const input of invalid) {
      expect(MaintenanceAiTriageSchema.safeParse(input).success).toBe(false);
    }
  });
});
