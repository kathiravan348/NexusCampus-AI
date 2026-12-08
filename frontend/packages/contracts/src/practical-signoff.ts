import { z } from "zod";
import { IdSchema, NameSchema, UtcDateTimeSchema } from "./common";

const MAX_ENTRY_DURATION_MS = 24 * 60 * 60 * 1000;
const requiredSignoffsSchema = z.int().min(1).max(50);
const requiredHoursSchema = z
  .number()
  .positive()
  .max(5000)
  .refine((hours) => /^\d+(?:\.\d)?$/.test(String(hours)), {
    message: "requiredHours must have at most one decimal place",
  })
  .nullable();
const noteSchema = z.string().trim().min(1).max(500).nullable();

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

function withinEntryDuration(startedAt: string, endedAt: string): boolean {
  const [startBase, startFraction] = splitInstant(startedAt);
  const [endBase, endFraction] = splitInstant(endedAt);
  // Compare fractions separately at the limit to preserve sub-millisecond precision.
  const baseDuration = Date.parse(`${endBase}Z`) - Date.parse(`${startBase}Z`);
  return (
    baseDuration < MAX_ENTRY_DURATION_MS ||
    (baseDuration === MAX_ENTRY_DURATION_MS && compareFractions(endFraction, startFraction) <= 0)
  );
}

export const PracticalKindSchema = z.enum(["practical", "clinical", "flight"]);
export type PracticalKind = z.infer<typeof PracticalKindSchema>;

export const PracticalCompetencySchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    institutionId: IdSchema,
    code: z.string().regex(/^[A-Z0-9][A-Z0-9_-]{1,31}$/),
    title: NameSchema,
    kind: PracticalKindSchema,
    requiredSignoffs: requiredSignoffsSchema,
    requiredHours: requiredHoursSchema,
    active: z.boolean(),
    createdAt: UtcDateTimeSchema,
    updatedAt: UtcDateTimeSchema,
  })
  .refine((competency) => competency.kind !== "flight" || competency.requiredHours !== null, {
    message: "requiredHours is required for flight competencies",
    path: ["requiredHours"],
  })
  .refine((competency) => atOrAfter(competency.updatedAt, competency.createdAt), {
    message: "updatedAt is before createdAt",
    path: ["updatedAt"],
  });
export type PracticalCompetency = z.infer<typeof PracticalCompetencySchema>;

/**
 * L2 log entry keyed by `clientId` for offline replay. The server checks that only the
 * named supervisor signs. Clinical entries never carry patient names, ids or record
 * numbers (V-2). A signed entry is never edited. A correction is a new entry.
 */
export const PracticalLogEntrySchema = z
  .strictObject({
    id: IdSchema,
    clientId: z.uuid(),
    tenantId: IdSchema,
    competencyId: IdSchema,
    learnerId: IdSchema,
    startedAt: UtcDateTimeSchema,
    endedAt: UtcDateTimeSchema,
    /** Optional M57 asset such as an aircraft, simulator or skills-lab manikin. */
    assetId: IdSchema.nullable(),
    supervisorStaffProfileId: IdSchema,
    note: noteSchema,
    /** Opaque D126 file ids only. */
    evidenceFileIds: z
      .array(IdSchema)
      .max(5)
      .refine((ids) => new Set(ids).size === ids.length, {
        message: "evidenceFileIds must be unique",
      }),
    status: z.enum(["submitted", "signed_off", "rejected"]),
    decidedAt: UtcDateTimeSchema.nullable(),
    rejectionNote: noteSchema,
    createdAt: UtcDateTimeSchema,
    updatedAt: UtcDateTimeSchema,
  })
  .refine((entry) => compareInstants(entry.endedAt, entry.startedAt) > 0, {
    message: "endedAt must be after startedAt",
    path: ["endedAt"],
  })
  .refine((entry) => withinEntryDuration(entry.startedAt, entry.endedAt), {
    message: "endedAt must be no more than 24 hours after startedAt",
    path: ["endedAt"],
  })
  .refine((entry) => (entry.status !== "submitted") === (entry.decidedAt !== null), {
    message: "decidedAt is required for signed-off and rejected entries only",
    path: ["decidedAt"],
  })
  .refine((entry) => entry.decidedAt === null || atOrAfter(entry.decidedAt, entry.endedAt), {
    message: "decidedAt is before endedAt",
    path: ["decidedAt"],
  })
  .refine((entry) => (entry.status === "rejected") === (entry.rejectionNote !== null), {
    message: "rejectionNote is required for rejected entries only",
    path: ["rejectionNote"],
  })
  .refine((entry) => atOrAfter(entry.createdAt, entry.endedAt), {
    message: "createdAt is before endedAt",
    path: ["createdAt"],
  })
  .refine((entry) => atOrAfter(entry.updatedAt, entry.createdAt), {
    message: "updatedAt is before createdAt",
    path: ["updatedAt"],
  });
export type PracticalLogEntry = z.infer<typeof PracticalLogEntrySchema>;

/** Read-only progress computed from signed-off log entries. */
export const PracticalProgressSchema = z
  .strictObject({
    competencyId: IdSchema,
    learnerId: IdSchema,
    requiredSignoffs: requiredSignoffsSchema,
    requiredHours: requiredHoursSchema,
    signedOffCount: z.int().nonnegative(),
    signedOffHours: z.number().nonnegative(),
    complete: z.boolean(),
  })
  .refine(
    ({ requiredSignoffs, requiredHours, signedOffCount, signedOffHours, complete }) =>
      complete ===
      (signedOffCount >= requiredSignoffs &&
        (requiredHours === null || signedOffHours >= requiredHours)),
    {
      message: "complete must match the required signoffs and hours",
      path: ["complete"],
    },
  );
export type PracticalProgress = z.infer<typeof PracticalProgressSchema>;

export const PracticalLogEntryInputSchema = z
  .strictObject({
    clientId: z.uuid(),
    competencyId: IdSchema,
    learnerId: IdSchema,
    startedAt: UtcDateTimeSchema,
    endedAt: UtcDateTimeSchema,
    assetId: IdSchema.nullable(),
    note: noteSchema,
    evidenceFileIds: z
      .array(IdSchema)
      .max(5)
      .refine((ids) => new Set(ids).size === ids.length, {
        message: "evidenceFileIds must be unique",
      }),
  })
  .refine((entry) => compareInstants(entry.endedAt, entry.startedAt) > 0, {
    message: "endedAt must be after startedAt",
    path: ["endedAt"],
  })
  .refine((entry) => withinEntryDuration(entry.startedAt, entry.endedAt), {
    message: "endedAt must be no more than 24 hours after startedAt",
    path: ["endedAt"],
  });
export type PracticalLogEntryInput = z.infer<typeof PracticalLogEntryInputSchema>;

export const PracticalRejectInputSchema = z.strictObject({
  note: z.string().trim().min(1).max(500),
});
export type PracticalRejectInput = z.infer<typeof PracticalRejectInputSchema>;
