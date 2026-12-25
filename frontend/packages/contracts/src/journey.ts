import { z } from "zod";
import { IdSchema, IsoDateSchema, UtcDateTimeSchema } from "./common";
import { TripStatusSchema } from "./trips";

/**
 * M66 journey attendance checkpoints (NEX-831, ENH-M66-004): ordered named counts for departure,
 * buses, stops, activities and return; versioned participants (learners, staff and helpers);
 * append-only marks and departure clearances with offline client replay. Place names only —
 * learner coordinates are never recorded.
 */

const trimmed = (max: number) => z.string().trim().min(1).max(max);

export const JourneyPlanCheckpointKindSchema = z.enum([
  "departure",
  "bus",
  "stop",
  "activity",
  "return",
]);
export type JourneyPlanCheckpointKind = z.infer<typeof JourneyPlanCheckpointKindSchema>;

export const JourneyCheckpointKindSchema = z.enum([
  "departure",
  "bus",
  "stop",
  "activity",
  "return",
  "night_check",
  "morning_check",
]);
export type JourneyCheckpointKind = z.infer<typeof JourneyCheckpointKindSchema>;

export const JourneyPersonKindSchema = z.enum(["learner", "staff", "helper"]);
export type JourneyPersonKind = z.infer<typeof JourneyPersonKindSchema>;

export const JourneyMarkStatusSchema = z.enum(["present", "missing"]);
export type JourneyMarkStatus = z.infer<typeof JourneyMarkStatusSchema>;

export const JourneyPersonStateStatusSchema = z.enum(["unmarked", "present", "missing"]);
export type JourneyPersonStateStatus = z.infer<typeof JourneyPersonStateStatusSchema>;

export const JourneyPersonRefSchema = z.strictObject({
  kind: JourneyPersonKindSchema,
  refId: IdSchema,
});
export type JourneyPersonRef = z.infer<typeof JourneyPersonRefSchema>;

export const JourneyCheckpointInputSchema = z.strictObject({
  kind: JourneyPlanCheckpointKindSchema,
  name: trimmed(100),
  place: trimmed(100),
  plannedAt: UtcDateTimeSchema.nullable().default(null),
});
export type JourneyCheckpointInput = z.infer<typeof JourneyCheckpointInputSchema>;

export const JourneyHelperInputSchema = z.strictObject({
  name: trimmed(120),
  roleLabel: trimmed(60),
});
export type JourneyHelperInput = z.infer<typeof JourneyHelperInputSchema>;

export const JourneyPlanInputSchema = z
  .strictObject({
    tripVersion: z.int().min(1),
    checkpoints: z.array(JourneyCheckpointInputSchema).min(1).max(50),
    helpers: z.array(JourneyHelperInputSchema).max(30).default([]),
  })
  .superRefine((plan, ctx) => {
    const times = plan.checkpoints
      .map((c) => c.plannedAt)
      .filter((t): t is string => t !== null)
      .map((t) => Date.parse(t));
    if (times.some((t, i) => i > 0 && t < times[i - 1]!)) {
      ctx.addIssue({
        code: "custom",
        path: ["checkpoints"],
        message: "Planned times must not go backwards",
      });
    }
    const seen = new Set<string>();
    for (const h of plan.helpers) {
      const key = `${h.name.toLowerCase()}\u0000${h.roleLabel.toLowerCase()}`;
      if (seen.has(key)) {
        ctx.addIssue({ code: "custom", path: ["helpers"], message: "Helpers must be unique" });
        break;
      }
      seen.add(key);
    }
  });
export type JourneyPlanInput = z.infer<typeof JourneyPlanInputSchema>;

export const JourneyMarkInputSchema = z.strictObject({
  tripId: IdSchema,
  tripVersion: z.int().min(1),
  checkpointId: IdSchema,
  personKind: JourneyPersonKindSchema,
  personRefId: IdSchema,
  status: JourneyMarkStatusSchema,
  recordedAt: UtcDateTimeSchema,
  clientId: z.uuid(),
  deviceId: IdSchema,
  busId: IdSchema.nullable().optional(),
  groupId: IdSchema.nullable().optional(),
});
export type JourneyMarkInput = z.infer<typeof JourneyMarkInputSchema>;

export const JourneyClearanceInputSchema = z
  .strictObject({
    tripId: IdSchema,
    tripVersion: z.int().min(1),
    checkpointId: IdSchema,
    clearedAt: UtcDateTimeSchema,
    exceptedPeople: z.array(JourneyPersonRefSchema).max(550).default([]),
    reason: trimmed(300).nullable().default(null),
    clientId: z.uuid(),
    deviceId: IdSchema,
  })
  .superRefine((c, ctx) => {
    const keys = c.exceptedPeople.map((p) => `${p.kind}:${p.refId}`);
    if (new Set(keys).size !== keys.length) {
      ctx.addIssue({
        code: "custom",
        path: ["exceptedPeople"],
        message: "Excepted people must be unique",
      });
    }
    if (c.exceptedPeople.length > 0 !== (c.reason !== null)) {
      ctx.addIssue({
        code: "custom",
        path: ["reason"],
        message: "Reason is required iff excepted people are listed",
      });
    }
  });
export type JourneyClearanceInput = z.infer<typeof JourneyClearanceInputSchema>;

export const JourneyParticipantSchema = z.strictObject({
  kind: JourneyPersonKindSchema,
  refId: IdSchema,
  name: trimmed(200),
  roleLabel: trimmed(60).nullable(),
});
export type JourneyParticipant = z.infer<typeof JourneyParticipantSchema>;

export const JourneyPersonStateSchema = z.strictObject({
  kind: JourneyPersonKindSchema,
  refId: IdSchema,
  name: trimmed(200),
  roleLabel: trimmed(60).nullable(),
  status: JourneyPersonStateStatusSchema,
  recordedAt: UtcDateTimeSchema.nullable(),
  recordedByStaffProfileId: IdSchema.nullable(),
  recordedByName: trimmed(200).nullable(),
  busId: IdSchema.nullable().optional(),
  busLabel: trimmed(80).nullable().optional(),
  groupId: IdSchema.nullable().optional(),
  groupLabel: trimmed(80).nullable().optional(),
});
export type JourneyPersonState = z.infer<typeof JourneyPersonStateSchema>;

export const JourneyBusCountSchema = z.strictObject({
  busId: IdSchema,
  label: trimmed(80),
  expectedCount: z.int().min(0),
  confirmedCount: z.int().min(0),
  missingCount: z.int().min(0),
});
export type JourneyBusCount = z.infer<typeof JourneyBusCountSchema>;

export const JourneyGroupCountSchema = z.strictObject({
  groupId: IdSchema,
  busId: IdSchema,
  label: trimmed(80),
  staffName: trimmed(200),
  expectedCount: z.int().min(0),
  confirmedCount: z.int().min(0),
  missingCount: z.int().min(0),
});
export type JourneyGroupCount = z.infer<typeof JourneyGroupCountSchema>;

export const JourneyUnplacedCountSchema = z.strictObject({
  expectedCount: z.int().min(0),
  confirmedCount: z.int().min(0),
  missingCount: z.int().min(0),
});
export type JourneyUnplacedCount = z.infer<typeof JourneyUnplacedCountSchema>;

export const JourneyClearanceSummarySchema = z.strictObject({
  id: IdSchema,
  clearedAt: UtcDateTimeSchema,
  clearedByStaffProfileId: IdSchema,
  clearedByName: trimmed(200),
  exceptedPeople: z.array(JourneyPersonRefSchema),
  hasReason: z.boolean(),
});
export type JourneyClearanceSummary = z.infer<typeof JourneyClearanceSummarySchema>;

export const JourneyCheckpointSchema = z.strictObject({
  id: IdSchema,
  position: z.int().min(0).max(199),
  kind: JourneyCheckpointKindSchema,
  name: trimmed(100),
  place: trimmed(100),
  plannedAt: UtcDateTimeSchema.nullable(),
  stayNight: IsoDateSchema.nullable().optional(),
  expectedCount: z.int().min(0),
  confirmedCount: z.int().min(0),
  missingCount: z.int().min(0),
  people: z.array(JourneyPersonStateSchema),
  cleared: z.boolean(),
  clearance: JourneyClearanceSummarySchema.nullable(),
  busCounts: z.array(JourneyBusCountSchema).optional(),
  groupCounts: z.array(JourneyGroupCountSchema).optional(),
  unplacedCount: JourneyUnplacedCountSchema.nullable().optional(),
});
export type JourneyCheckpoint = z.infer<typeof JourneyCheckpointSchema>;

export const JourneyViewSchema = z.strictObject({
  tripId: IdSchema,
  tripTitle: trimmed(200),
  tripStatus: TripStatusSchema,
  tripVersion: z.int().min(1),
  leaderStaffProfileId: IdSchema,
  canPlan: z.boolean(),
  canRecord: z.boolean(),
  isLeader: z.boolean(),
  planLocked: z.boolean(),
  participants: z.array(JourneyParticipantSchema),
  checkpoints: z.array(JourneyCheckpointSchema),
});
export type JourneyView = z.infer<typeof JourneyViewSchema>;

export const JourneyExceptionDetailSchema = z.strictObject({
  clearanceId: IdSchema,
  checkpointId: IdSchema,
  clearedAt: UtcDateTimeSchema,
  clearedByStaffProfileId: IdSchema,
  clearedByName: trimmed(200),
  exceptedPeople: z.array(JourneyPersonRefSchema),
  reason: trimmed(300).nullable(),
});
export type JourneyExceptionDetail = z.infer<typeof JourneyExceptionDetailSchema>;

export const JourneyExceptionsSchema = z.strictObject({
  tripId: IdSchema,
  tripVersion: z.int().min(1),
  items: z.array(JourneyExceptionDetailSchema),
});
export type JourneyExceptions = z.infer<typeof JourneyExceptionsSchema>;
