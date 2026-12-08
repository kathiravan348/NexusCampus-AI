import { describe, expect, it } from "vitest";
import {
  PracticalCompetencySchema,
  PracticalLogEntryInputSchema,
  PracticalLogEntrySchema,
  PracticalProgressSchema,
  PracticalRejectInputSchema,
  type PracticalCompetency,
  type PracticalLogEntry,
  type PracticalLogEntryInput,
  type PracticalProgress,
  type PracticalRejectInput,
} from "./practical-signoff";

const competency: PracticalCompetency = {
  id: "competency-1",
  tenantId: "tenant-1",
  institutionId: "institution-1",
  code: "SKILL_01",
  title: "Supervised practice",
  kind: "practical",
  requiredSignoffs: 2,
  requiredHours: null,
  active: true,
  createdAt: "2026-12-07T09:00:00Z",
  updatedAt: "2026-12-07T09:00:00.000Z",
};

const logEntry: PracticalLogEntry = {
  id: "entry-1",
  clientId: "cc2a907f-3ab8-4978-92db-7558cd4c7ee8",
  tenantId: competency.tenantId,
  competencyId: competency.id,
  learnerId: "learner-1",
  startedAt: "2026-12-07T10:00:00Z",
  endedAt: "2026-12-07T11:00:00Z",
  assetId: null,
  supervisorStaffProfileId: "staff-1",
  note: null,
  evidenceFileIds: ["file-1"],
  status: "submitted",
  decidedAt: null,
  rejectionNote: null,
  createdAt: "2026-12-07T11:00:00.0001Z",
  updatedAt: "2026-12-07T12:00:00Z",
};

const progress: PracticalProgress = {
  competencyId: competency.id,
  learnerId: logEntry.learnerId,
  requiredSignoffs: 2,
  requiredHours: null,
  signedOffCount: 2,
  signedOffHours: 1.234,
  complete: true,
};

describe("PracticalCompetencySchema", () => {
  it.each([
    { kind: "practical", requiredHours: null },
    { kind: "clinical", requiredHours: null },
    { kind: "flight", requiredHours: 5000 },
    { kind: "flight", requiredHours: 2.3 },
  ])("accepts $kind with required hours $requiredHours", (fields) => {
    expect(PracticalCompetencySchema.safeParse({ ...competency, ...fields }).success).toBe(true);
  });

  it.each([
    ["an extra key", { extra: true }],
    ["a bad code", { code: "skill 01" }],
    ["a one-character code", { code: "A" }],
    ["a flight competency without hours", { kind: "flight" }],
    ["hours with two decimals", { requiredHours: 1.23 }],
    ["zero required hours", { requiredHours: 0 }],
    ["more than 5000 required hours", { requiredHours: 5000.1 }],
    ["zero required signoffs", { requiredSignoffs: 0 }],
    ["fractional required signoffs", { requiredSignoffs: 1.5 }],
    ["more than 50 required signoffs", { requiredSignoffs: 51 }],
    ["an update before creation", { updatedAt: "2026-12-07T08:59:59.9999Z" }],
  ])("rejects %s", (_label, fields) => {
    expect(PracticalCompetencySchema.safeParse({ ...competency, ...fields }).success).toBe(false);
  });
});

describe("PracticalLogEntrySchema", () => {
  it.each([null, "asset-1"])("accepts each status with assetId %s", (assetId) => {
    expect(PracticalLogEntrySchema.parse({ ...logEntry, assetId }).status).toBe("submitted");
    expect(
      PracticalLogEntrySchema.parse({
        ...logEntry,
        assetId,
        status: "signed_off",
        decidedAt: logEntry.endedAt,
      }).status,
    ).toBe("signed_off");
    expect(
      PracticalLogEntrySchema.parse({
        ...logEntry,
        assetId,
        status: "rejected",
        decidedAt: logEntry.endedAt,
        rejectionNote: "  Repeat the practice session  ",
      }).rejectionNote,
    ).toBe("Repeat the practice session");
  });

  it("accepts sub-millisecond sessions and trims notes", () => {
    const entry = PracticalLogEntrySchema.parse({
      ...logEntry,
      startedAt: "2026-12-07T10:00:00.0001Z",
      endedAt: "2026-12-07T10:00:00.0002Z",
      note: "  Completed practice  ",
    });
    expect(entry.note).toBe("Completed practice");
  });

  it("accepts exactly 24 hours across a UTC date boundary", () => {
    const endedAt = "2027-01-01T10:00:00.00010Z";
    expect(
      PracticalLogEntrySchema.safeParse({
        ...logEntry,
        startedAt: "2026-12-31T10:00:00.0001Z",
        endedAt,
        createdAt: endedAt,
        updatedAt: endedAt,
        evidenceFileIds: ["file-1", "file-2", "file-3", "file-4", "file-5"],
      }).success,
    ).toBe(true);
  });

  it.each([
    ["an extra key", { extra: true }],
    ["a patient name", { patientName: "Example Patient" }],
    ["a patient id", { patientId: "patient-1" }],
    ["a patient record number", { patientRecordNumber: "record-1" }],
    ["a non-UUID replay key", { clientId: "entry-1" }],
    ["an end equal to the start", { endedAt: "2026-12-07T10:00:00.000Z" }],
    ["an end before the start", { endedAt: "2026-12-07T09:59:59Z" }],
    [
      "an end just over 24 hours after the start",
      { startedAt: "2026-12-06T11:00:00Z", endedAt: "2026-12-07T11:00:00.0001Z" },
    ],
    ["six evidence ids", { evidenceFileIds: ["f1", "f2", "f3", "f4", "f5", "f6"] }],
    ["duplicate evidence ids", { evidenceFileIds: ["file-1", "file-1"] }],
    ["a blank note", { note: "  " }],
    ["a long note", { note: "a".repeat(501) }],
    ["sign-off without a decision time", { status: "signed_off" }],
    ["rejection without a decision time", { status: "rejected", rejectionNote: "Try again" }],
    ["rejection without a note", { status: "rejected", decidedAt: logEntry.endedAt }],
    [
      "rejection with a blank note",
      { status: "rejected", decidedAt: logEntry.endedAt, rejectionNote: "  " },
    ],
    ["a decision time on a submission", { decidedAt: logEntry.endedAt }],
    ["a rejection note on a submission", { rejectionNote: "Try again" }],
    ["a decision before the end", { status: "signed_off", decidedAt: "2026-12-07T10:59:59.9999Z" }],
    ["creation before the end", { createdAt: "2026-12-07T10:59:59.9999Z" }],
    ["an update before creation", { updatedAt: "2026-12-07T11:00:00Z" }],
  ])("rejects %s", (_label, fields) => {
    expect(PracticalLogEntrySchema.safeParse({ ...logEntry, ...fields }).success).toBe(false);
  });
});

describe("PracticalProgressSchema", () => {
  it.each([
    { requiredHours: null, signedOffCount: 2, signedOffHours: 0, complete: true },
    { requiredHours: null, signedOffCount: 0, signedOffHours: 0, complete: false },
    { requiredHours: 1.2, signedOffCount: 2, signedOffHours: 1.2, complete: true },
    { requiredHours: 1.2, signedOffCount: 2, signedOffHours: 1.199, complete: false },
    { requiredHours: 1.2, signedOffCount: 1, signedOffHours: 2, complete: false },
  ])("accepts complete=$complete at $signedOffCount signoffs and $signedOffHours h", (fields) => {
    expect(PracticalProgressSchema.safeParse({ ...progress, ...fields }).success).toBe(true);
  });

  it.each([
    ["an extra key", { extra: true }],
    ["a negative count", { signedOffCount: -1, complete: false }],
    ["a fractional count", { signedOffCount: 2.5 }],
    ["negative hours", { signedOffHours: -1 }],
    ["complete below the required count", { signedOffCount: 1 }],
    ["complete below the required hours", { requiredHours: 1.3 }],
    ["incomplete when count and hours are met", { requiredHours: 1.2, complete: false }],
    ["incomplete when the count alone is required and met", { complete: false }],
  ])("rejects %s", (_label, fields) => {
    expect(PracticalProgressSchema.safeParse({ ...progress, ...fields }).success).toBe(false);
  });
});

const logEntryInput: PracticalLogEntryInput = {
  clientId: "cc2a907f-3ab8-4978-92db-7558cd4c7ee8",
  competencyId: competency.id,
  learnerId: "learner-1",
  startedAt: "2026-12-07T10:00:00Z",
  endedAt: "2026-12-07T11:30:00Z",
  assetId: null,
  note: "Completed skills-lab observation.",
  evidenceFileIds: ["file-1"],
};

describe("PracticalLogEntryInputSchema", () => {
  it("accepts valid input with nullable assetId/note, trims note, and accepts exactly 24h", () => {
    const parsed = PracticalLogEntryInputSchema.parse({
      ...logEntryInput,
      assetId: "asset-1",
      note: "  Trimmed note  ",
      startedAt: "2026-12-06T11:00:00.0001Z",
      endedAt: "2026-12-07T11:00:00.00010Z",
      evidenceFileIds: ["f1", "f2", "f3", "f4", "f5"],
    });
    expect(parsed.note).toBe("Trimmed note");
    expect(
      PracticalLogEntryInputSchema.parse({ ...logEntryInput, note: null, evidenceFileIds: [] })
        .note,
    ).toBeNull();
  });

  it.each([
    ["an extra key", { extra: true }],
    ["a supervisor field", { supervisorStaffProfileId: "staff-1" }],
    ["a patient name", { patientName: "Example Patient" }],
    ["a non-UUID clientId", { clientId: "entry-1" }],
    ["endedAt equal to startedAt", { endedAt: "2026-12-07T10:00:00.000Z" }],
    ["endedAt before startedAt", { endedAt: "2026-12-07T09:59:59Z" }],
    [
      "endedAt over 24 hours after startedAt",
      { startedAt: "2026-12-06T11:00:00Z", endedAt: "2026-12-07T11:00:00.0001Z" },
    ],
    ["blank note", { note: "   " }],
    ["overlong note", { note: "a".repeat(501) }],
    ["six evidence file ids", { evidenceFileIds: ["f1", "f2", "f3", "f4", "f5", "f6"] }],
    ["duplicate evidence file ids", { evidenceFileIds: ["file-1", "file-1"] }],
  ])("rejects %s", (_label, fields) => {
    expect(PracticalLogEntryInputSchema.safeParse({ ...logEntryInput, ...fields }).success).toBe(
      false,
    );
  });
});

describe("PracticalRejectInputSchema", () => {
  it("accepts and trims a non-empty note up to 500 characters", () => {
    const valid: PracticalRejectInput = PracticalRejectInputSchema.parse({
      note: "  Missing pre-check step  ",
    });
    expect(valid.note).toBe("Missing pre-check step");
    expect(PracticalRejectInputSchema.safeParse({ note: "a".repeat(500) }).success).toBe(true);
  });

  it.each([
    ["an extra key", { note: "Repeat drill", extra: true }],
    ["missing note", {}],
    ["null note", { note: null }],
    ["blank note", { note: "   " }],
    ["overlong note", { note: "a".repeat(501) }],
  ])("rejects %s", (_label, body) => {
    expect(PracticalRejectInputSchema.safeParse(body).success).toBe(false);
  });
});
