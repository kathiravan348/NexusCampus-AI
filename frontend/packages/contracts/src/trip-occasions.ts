import { z } from "zod";
import { IdSchema, UtcDateTimeSchema } from "./common";
import { LinkedTripOccasionKindSchema, TripOccasionKindSchema } from "./trips";

/**
 * M66 trip occasions & M17 class-attendance days-away suggestions (NEX-836, ENH-M66-009, ENH-M17-007).
 * DayAway intentionally carries ONLY learnerId and suggestedStatus ('excused' on a trip, 'on_leave' with an approved leave) — never destination,
 * health, consent or payment detail.
 */

const trimmed = (max: number) => z.string().trim().min(1).max(max);

export const OccasionLearnerSchema = z.strictObject({
  learnerId: IdSchema,
  name: trimmed(200),
});
export type OccasionLearner = z.infer<typeof OccasionLearnerSchema>;

export const TripOccasionPrefillSchema = z.strictObject({
  occasionKind: LinkedTripOccasionKindSchema,
  sourceRefId: IdSchema,
  sourceTitle: trimmed(200),
  sourceStatus: trimmed(40),
  sourceCancelled: z.boolean(),
  campusId: IdSchema.nullable(),
  suggestedTitle: trimmed(200),
  suggestedDestination: trimmed(200),
  suggestedDepartsAt: UtcDateTimeSchema,
  suggestedReturnsAt: UtcDateTimeSchema,
  learnerIds: z.array(IdSchema).max(500),
  learners: z.array(OccasionLearnerSchema).max(500),
});
export type TripOccasionPrefill = z.infer<typeof TripOccasionPrefillSchema>;

export const TripOccasionSyncSchema = z.strictObject({
  tripId: IdSchema,
  occasionKind: TripOccasionKindSchema,
  sourceRefId: IdSchema.nullable(),
  sourceAvailable: z.boolean(),
  sourceTitle: trimmed(200).nullable(),
  sourceStatus: trimmed(40).nullable(),
  sourceCancelled: z.boolean(),
  addedLearners: z.array(OccasionLearnerSchema).max(500),
  removedLearners: z.array(OccasionLearnerSchema).max(500),
  canApply: z.boolean(),
});
export type TripOccasionSync = z.infer<typeof TripOccasionSyncSchema>;

export const DayAwaySchema = z.strictObject({
  learnerId: IdSchema,
  suggestedStatus: z.enum(["excused", "on_leave"]),
});
export type DayAway = z.infer<typeof DayAwaySchema>;
