import { describe, expect, it } from "vitest";
import {
  ArchiveLegalHoldInputSchema,
  ArchiveRecordKindSchema,
  ArchiveRecordSchema,
  ArchiveRecordSubjectEntitySchema,
  ArchiveRecordVersionSchema,
  type ArchiveRecord,
  type ArchiveRecordVersion,
} from "./archive";
import { RetentionStateSchema } from "./common";

const VALID_SHA256 = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

const baseRecord: ArchiveRecord = {
  id: "arc_01",
  tenantId: "ten_01",
  institutionId: "inst_01",
  kind: "transcript",
  title: "Transcript 2025-26",
  subject: { entity: "learner", id: "lrn_01" },
  sourceModule: "M22",
  currentVersion: 1,
  retentionState: "active",
  retainUntil: "2036-06-30",
  legalHold: false,
  legalHoldNote: null,
  createdAt: "2026-06-15T10:00:00Z",
  updatedAt: "2026-06-15T10:00:00Z",
};

const version1: ArchiveRecordVersion = {
  id: "arcv_01",
  tenantId: "ten_01",
  recordId: "arc_01",
  version: 1,
  fileId: "file_arc_01",
  sha256: VALID_SHA256,
  sizeBytes: 245_760,
  mediaType: "application/pdf",
  reason: "initial",
  correctionNote: null,
  supersedesVersion: null,
  recordedByStaffProfileId: "stf_01",
  createdAt: "2026-06-15T10:00:00Z",
};

const version3: ArchiveRecordVersion = {
  id: "arcv_03",
  tenantId: "ten_01",
  recordId: "arc_01",
  version: 3,
  fileId: "file_arc_03",
  sha256: VALID_SHA256,
  sizeBytes: 251_904,
  mediaType: "application/pdf",
  reason: "correction",
  correctionNote: "Corrected subject code following exam board moderation.",
  supersedesVersion: 2,
  recordedByStaffProfileId: "stf_02",
  createdAt: "2026-06-20T12:30:00Z",
};

const parseRecord = (overrides: Record<string, unknown> = {}) =>
  ArchiveRecordSchema.safeParse({ ...baseRecord, ...overrides }).success;

const parseVersion = (base: ArchiveRecordVersion, overrides: Record<string, unknown> = {}) =>
  ArchiveRecordVersionSchema.safeParse({ ...base, ...overrides }).success;

describe("ArchiveRecordSchema", () => {
  it("accepts a record of every kind", () => {
    for (const kind of ArchiveRecordKindSchema.options) {
      expect(parseRecord({ kind })).toBe(true);
    }
  });

  it("accepts records with every subject entity and without a subject", () => {
    expect(parseRecord({ subject: null })).toBe(true);
    for (const entity of ArchiveRecordSubjectEntitySchema.options) {
      expect(parseRecord({ subject: { entity, id: `ref_${entity}_01` } })).toBe(true);
    }
  });

  it("accepts records with and without a legal hold and in every retention state", () => {
    for (const retentionState of RetentionStateSchema.options) {
      const retainUntil = retentionState === "crypto_shredded" ? null : "2036-06-30";
      expect(parseRecord({ retentionState, retainUntil })).toBe(true);
    }

    for (const retentionState of ["active", "archived"] as const) {
      expect(
        parseRecord({
          retentionState,
          legalHold: true,
          legalHoldNote: "Pending statutory audit inquiry #2026-14.",
          updatedAt: "2026-06-16T08:00:00Z",
        }),
      ).toBe(true);
    }
  });

  it("accepts equal timestamps with differing fractional precision", () => {
    expect(
      parseRecord({
        createdAt: "2026-06-15T10:00:00.000Z",
        updatedAt: "2026-06-15T10:00:00Z",
      }),
    ).toBe(true);
  });

  it("rejects extra keys on record and subject", () => {
    expect(parseRecord({ extra: true })).toBe(false);
    expect(parseRecord({ subject: { entity: "learner", id: "lrn_01", extra: "x" } })).toBe(false);
  });

  it("rejects legalHold without a note and a note without a legalHold", () => {
    expect(parseRecord({ legalHold: true, legalHoldNote: null })).toBe(false);
    expect(parseRecord({ legalHold: true, legalHoldNote: "   " })).toBe(false);
    expect(parseRecord({ legalHold: false, legalHoldNote: "Unexpected note" })).toBe(false);
  });

  it("rejects crypto_shredded under legal hold", () => {
    expect(
      parseRecord({
        retentionState: "crypto_shredded",
        legalHold: true,
        legalHoldNote: "Regulatory hold",
      }),
    ).toBe(false);
  });

  it("rejects currentVersion 0 and non-positive or fractional values", () => {
    expect(parseRecord({ currentVersion: 0 })).toBe(false);
    expect(parseRecord({ currentVersion: -1 })).toBe(false);
    expect(parseRecord({ currentVersion: 1.5 })).toBe(false);
  });

  it("rejects updatedAt before createdAt", () => {
    expect(
      parseRecord({
        createdAt: "2026-06-15T10:00:00Z",
        updatedAt: "2026-06-15T09:59:59Z",
      }),
    ).toBe(false);
    expect(
      parseRecord({
        createdAt: "2026-06-15T10:00:00.200Z",
        updatedAt: "2026-06-15T10:00:00.100Z",
      }),
    ).toBe(false);
  });
});

describe("ArchiveRecordVersionSchema", () => {
  it("accepts version 1 initial, version 2 reissue, and version 3 correction", () => {
    expect(parseVersion(version1)).toBe(true);
    expect(parseVersion(version3)).toBe(true);
    expect(
      parseVersion(version3, {
        id: "arcv_02",
        version: 2,
        supersedesVersion: 1,
        reason: "reissue",
        correctionNote: "Reissued with updated registrar seal.",
        sizeBytes: 1_073_741_824,
      }),
    ).toBe(true);
  });

  it("rejects extra keys", () => {
    expect(parseVersion(version1, { extra: 1 })).toBe(false);
  });

  it("rejects bad sha256 values", () => {
    expect(parseVersion(version1, { sha256: VALID_SHA256.toUpperCase() })).toBe(false);
    expect(parseVersion(version1, { sha256: VALID_SHA256.slice(0, 63) })).toBe(false);
    expect(parseVersion(version1, { sha256: `g${VALID_SHA256.slice(1)}` })).toBe(false);
  });

  it("rejects sizeBytes 0 and out-of-range values", () => {
    expect(parseVersion(version1, { sizeBytes: 0 })).toBe(false);
    expect(parseVersion(version1, { sizeBytes: 1_073_741_825 })).toBe(false);
  });

  it("rejects invalid supersedesVersion chains", () => {
    expect(parseVersion(version1, { supersedesVersion: 1 })).toBe(false);
    expect(parseVersion(version3, { supersedesVersion: 1 })).toBe(false);
    expect(parseVersion(version3, { supersedesVersion: null })).toBe(false);
  });

  it("rejects a correction or reissue without a note", () => {
    expect(parseVersion(version3, { correctionNote: null })).toBe(false);
    expect(parseVersion(version3, { reason: "reissue", correctionNote: null })).toBe(false);
  });

  it("rejects initial on version 2 and non-initial on version 1", () => {
    const v2Initial = { version: 2, supersedesVersion: 1, reason: "initial" };
    expect(parseVersion(version1, v2Initial)).toBe(false);
    expect(parseVersion(version1, { reason: "correction", correctionNote: "Note" })).toBe(false);
  });
});

describe("ArchiveLegalHoldInputSchema", () => {
  it("accepts setting a hold with a note and lifting a hold with null note", () => {
    expect(
      ArchiveLegalHoldInputSchema.parse({ legalHold: true, note: "Pending audit inquiry." }),
    ).toEqual({ legalHold: true, note: "Pending audit inquiry." });
    expect(ArchiveLegalHoldInputSchema.parse({ legalHold: false, note: null })).toEqual({
      legalHold: false,
      note: null,
    });
  });

  it("requires note iff legalHold is true on path note and rejects invalid inputs", () => {
    const missingNote = ArchiveLegalHoldInputSchema.safeParse({ legalHold: true, note: null });
    expect(missingNote.success).toBe(false);
    if (!missingNote.success) {
      expect(missingNote.error.issues[0]?.path).toEqual(["note"]);
    }

    const strayNote = ArchiveLegalHoldInputSchema.safeParse({
      legalHold: false,
      note: "Not allowed when lifting hold",
    });
    expect(strayNote.success).toBe(false);
    if (!strayNote.success) {
      expect(strayNote.error.issues[0]?.path).toEqual(["note"]);
    }

    const invalid = [
      { legalHold: false, note: null, extra: true },
      { legalHold: true, note: "   " },
      { legalHold: true, note: "x".repeat(301) },
    ];
    for (const input of invalid) {
      expect(ArchiveLegalHoldInputSchema.safeParse(input).success).toBe(false);
    }
  });
});
