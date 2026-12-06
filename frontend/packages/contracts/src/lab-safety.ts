import { z } from "zod";
import { IdSchema, IsoDateSchema, NameSchema, UtcDateTimeSchema } from "./common";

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

export const LabSafetyLogKindSchema = z.enum([
  "chemical_use",
  "chemical_disposal",
  "spill",
  "incident",
  "inspection",
]);
export type LabSafetyLogKind = z.infer<typeof LabSafetyLogKindSchema>;

export const LabSafetyUnitSchema = z.enum(["ml", "l", "g", "kg", "each"]);
export type LabSafetyUnit = z.infer<typeof LabSafetyUnitSchema>;

/**
 * L2 safety log entry keyed by `clientId` for offline replay.
 * A log entry is never edited. A correction is a new entry. Stock changes stay in M57 movements.
 */
export const LabSafetyLogEntrySchema = z
  .strictObject({
    id: IdSchema,
    clientId: z.uuid(),
    tenantId: IdSchema,
    institutionId: IdSchema,
    roomId: IdSchema,
    kind: LabSafetyLogKindSchema,
    stockItemId: IdSchema.nullable(),
    quantity: z.number().positive().max(100000).nullable(),
    unit: LabSafetyUnitSchema.nullable(),
    note: z.string().trim().min(1).max(1000).nullable(),
    loggedByStaffProfileId: IdSchema,
    occurredAt: UtcDateTimeSchema,
    createdAt: UtcDateTimeSchema,
  })
  .refine(
    (entry) =>
      (entry.kind !== "chemical_use" && entry.kind !== "chemical_disposal") ||
      entry.stockItemId !== null,
    {
      message: "stockItemId is required for chemical use or disposal",
      path: ["stockItemId"],
    },
  )
  .refine((entry) => (entry.quantity !== null) === (entry.stockItemId !== null), {
    message: "quantity and stockItemId must be set together",
    path: ["quantity"],
  })
  .refine((entry) => (entry.unit !== null) === (entry.quantity !== null), {
    message: "unit and quantity must be set together",
    path: ["unit"],
  })
  .refine((entry) => (entry.kind !== "spill" && entry.kind !== "incident") || entry.note !== null, {
    message: "note is required for a spill or incident",
    path: ["note"],
  })
  .refine((entry) => atOrAfter(entry.createdAt, entry.occurredAt), {
    message: "createdAt is before occurredAt",
    path: ["createdAt"],
  });
export type LabSafetyLogEntry = z.infer<typeof LabSafetyLogEntrySchema>;

export const LabRiskItemResultSchema = z.enum(["pass", "fail", "not_applicable"]);
export type LabRiskItemResult = z.infer<typeof LabRiskItemResultSchema>;

export const LabRiskItemSchema = z.strictObject({
  key: z.string().regex(/^[a-z][a-z0-9_]{1,60}$/),
  label: NameSchema,
  result: LabRiskItemResultSchema,
});
export type LabRiskItem = z.infer<typeof LabRiskItemSchema>;

export const LabRiskOutcomeSchema = z.enum(["cleared", "blocked"]);
export type LabRiskOutcome = z.infer<typeof LabRiskOutcomeSchema>;

export const LabRiskCheckSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    roomId: IdSchema,
    sessionLabel: NameSchema,
    items: z
      .array(LabRiskItemSchema)
      .min(1)
      .max(30)
      .refine((items) => new Set(items.map((item) => item.key)).size === items.length, {
        message: "item keys must be unique",
      }),
    outcome: LabRiskOutcomeSchema,
    checkedByStaffProfileId: IdSchema,
    checkedAt: UtcDateTimeSchema,
    blockNote: z.string().trim().min(1).max(500).nullable(),
    createdAt: UtcDateTimeSchema,
  })
  .refine((check) => (check.outcome === "blocked") === (check.blockNote !== null), {
    message: "blockNote is set exactly when the outcome is blocked",
    path: ["blockNote"],
  })
  .refine(
    ({ outcome, items }) =>
      (outcome === "blocked") === items.some((item) => item.result === "fail"),
    {
      message: "outcome must be blocked exactly when an item fails",
      path: ["outcome"],
    },
  )
  .refine((check) => atOrAfter(check.createdAt, check.checkedAt), {
    message: "createdAt is before checkedAt",
    path: ["createdAt"],
  });
export type LabRiskCheck = z.infer<typeof LabRiskCheckSchema>;

export const EquipmentCalibrationKindSchema = z.enum([
  "calibration",
  "maintenance_certificate",
  "safety_test",
]);
export type EquipmentCalibrationKind = z.infer<typeof EquipmentCalibrationKindSchema>;

export const EquipmentCalibrationResultSchema = z.enum(["pass", "fail", "adjusted"]);
export type EquipmentCalibrationResult = z.infer<typeof EquipmentCalibrationResultSchema>;

/** The server computes due dates and reminders from `validUntil`. */
export const EquipmentCalibrationSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    assetId: IdSchema,
    kind: EquipmentCalibrationKindSchema,
    performedOn: IsoDateSchema,
    validUntil: IsoDateSchema.nullable(),
    result: EquipmentCalibrationResultSchema,
    /** Name of the person or outside lab that performed the work. */
    performedBy: NameSchema,
    /** Opaque D126 file id only. */
    certificateFileId: IdSchema.nullable(),
    note: z.string().trim().min(1).max(500).nullable(),
    recordedByStaffProfileId: IdSchema,
    createdAt: UtcDateTimeSchema,
    updatedAt: UtcDateTimeSchema,
  })
  .refine((record) => record.validUntil === null || record.validUntil > record.performedOn, {
    message: "validUntil must be after performedOn",
    path: ["validUntil"],
  })
  .refine((record) => record.result !== "fail" || record.note !== null, {
    message: "note is required when the result is fail",
    path: ["note"],
  })
  .refine((record) => atOrAfter(record.updatedAt, record.createdAt), {
    message: "updatedAt is before createdAt",
    path: ["updatedAt"],
  });
export type EquipmentCalibration = z.infer<typeof EquipmentCalibrationSchema>;
