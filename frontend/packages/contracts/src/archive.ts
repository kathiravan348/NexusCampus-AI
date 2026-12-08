import { z } from "zod";
import {
  IdSchema,
  IsoDateSchema,
  ModuleIdSchema,
  RetentionStateSchema,
  UtcDateTimeSchema,
} from "./common";

const MAX_ARCHIVE_FILE_BYTES = 1_073_741_824;

function splitInstant(value: string): [string, string] {
  const [base = "", fraction = ""] = value.slice(0, -1).split(".", 2);
  return [base.padEnd(19, ":00"), fraction];
}

function compareFractions(left: string, right: string): number {
  const precision = Math.max(left.length, right.length);
  const a = left.padEnd(precision, "0");
  const b = right.padEnd(precision, "0");
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function compareInstants(left: string, right: string): number {
  const [leftBase, leftFraction] = splitInstant(left);
  const [rightBase, rightFraction] = splitInstant(right);
  if (leftBase !== rightBase) return leftBase < rightBase ? -1 : 1;
  return compareFractions(leftFraction, rightFraction);
}

function atOrAfter(later: string, earlier: string): boolean {
  return compareInstants(later, earlier) >= 0;
}

const timestamps = { createdAt: UtcDateTimeSchema, updatedAt: UtcDateTimeSchema };
const timestampsInOrder = ({ createdAt, updatedAt }: { createdAt: string; updatedAt: string }) =>
  atOrAfter(updatedAt, createdAt);
const timestampIssue = { message: "updatedAt is before createdAt", path: ["updatedAt"] };

export const ArchiveRecordKindSchema = z.enum([
  "transcript",
  "certificate",
  "register",
  "statutory_return",
  "staff_record",
  "minutes",
  "other",
]);
export type ArchiveRecordKind = z.infer<typeof ArchiveRecordKindSchema>;

export const ArchiveRecordSubjectEntitySchema = z.enum([
  "learner",
  "staff",
  "institution",
  "course",
  "other",
]);
export type ArchiveRecordSubjectEntity = z.infer<typeof ArchiveRecordSubjectEntitySchema>;

export const ArchiveRecordSubjectSchema = z.strictObject({
  entity: ArchiveRecordSubjectEntitySchema,
  id: IdSchema,
});
export type ArchiveRecordSubject = z.infer<typeof ArchiveRecordSubjectSchema>;

/**
 * Digital archive record (M88).
 * Records are never edited or deleted by a person; purge happens only through M06 retention
 * when no legal hold applies (D140 rule 5).
 */
export const ArchiveRecordSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    institutionId: IdSchema,
    kind: ArchiveRecordKindSchema,
    /** Document name only (e.g. "Transcript 2025-26") — never carries personal values. */
    title: z.string().trim().min(1).max(200),
    subject: ArchiveRecordSubjectSchema.nullable(),
    sourceModule: ModuleIdSchema,
    currentVersion: z.int().min(1),
    retentionState: RetentionStateSchema,
    retainUntil: IsoDateSchema.nullable(),
    legalHold: z.boolean(),
    legalHoldNote: z.string().trim().min(1).max(300).nullable(),
    ...timestamps,
  })
  .refine((record) => (record.legalHoldNote !== null) === record.legalHold, {
    message: "legalHoldNote is set iff legalHold is true",
    path: ["legalHoldNote"],
  })
  .refine((record) => record.retentionState !== "crypto_shredded" || !record.legalHold, {
    message: "crypto_shredded record cannot be under legal hold",
    path: ["legalHold"],
  })
  .refine(timestampsInOrder, timestampIssue);
export type ArchiveRecord = z.infer<typeof ArchiveRecordSchema>;

export const ArchiveRecordVersionReasonSchema = z.enum(["initial", "correction", "reissue"]);
export type ArchiveRecordVersionReason = z.infer<typeof ArchiveRecordVersionReasonSchema>;

/**
 * Append-only (WORM) version of an M88 archive record.
 * A version is never changed; a correction is recorded as a new version (D140 rule 5).
 */
export const ArchiveRecordVersionSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    recordId: IdSchema,
    version: z.int().min(1),
    /** Opaque D126 file id only — no storage keys or URLs. */
    fileId: IdSchema,
    sha256: z.string().regex(/^[a-f0-9]{64}$/, {
      message: "Must be a 64-character lowercase SHA-256 hex digest",
    }),
    sizeBytes: z.int().min(1).max(MAX_ARCHIVE_FILE_BYTES),
    mediaType: z.string().trim().min(1).max(100),
    reason: ArchiveRecordVersionReasonSchema,
    correctionNote: z.string().trim().min(1).max(500).nullable(),
    supersedesVersion: z.int().min(1).nullable(),
    recordedByStaffProfileId: IdSchema,
    createdAt: UtcDateTimeSchema,
  })
  .refine((version) => (version.reason === "initial") === (version.version === 1), {
    message: "reason is initial iff version is 1",
    path: ["reason"],
  })
  .refine((version) => version.reason === "initial" || version.correctionNote !== null, {
    message: "correctionNote is required unless reason is initial",
    path: ["correctionNote"],
  })
  .refine(
    (version) =>
      version.version === 1
        ? version.supersedesVersion === null
        : version.supersedesVersion === version.version - 1,
    {
      message: "supersedesVersion must be null for version 1 and version - 1 otherwise",
      path: ["supersedesVersion"],
    },
  );
export type ArchiveRecordVersion = z.infer<typeof ArchiveRecordVersionSchema>;

/** Input for setting or lifting a legal hold on an archive record (M88, D140 rule 5, NEX-429). */
export const ArchiveLegalHoldInputSchema = z
  .strictObject({
    legalHold: z.boolean(),
    note: z.string().trim().min(1).max(300).nullable(),
  })
  .refine((input) => (input.note !== null) === input.legalHold, {
    message: "note is set iff legalHold is true",
    path: ["note"],
  });
export type ArchiveLegalHoldInput = z.infer<typeof ArchiveLegalHoldInputSchema>;
