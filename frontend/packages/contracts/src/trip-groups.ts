import { z } from "zod";
import { IdSchema, UtcDateTimeSchema } from "./common";
import { JourneyPersonKindSchema } from "./journey";

/**
 * M66 trip buses, small groups, append-only placements and student bus leader (NEX-832, D311, D333).
 */

const trimmed = (max: number) => z.string().trim().min(1).max(max);

export const StudentLeaderEventSchema = z.enum(["boarded", "got_off"]);
export type StudentLeaderEvent = z.infer<typeof StudentLeaderEventSchema>;

export const TripBusInputSchema = z.strictObject({
  id: IdSchema.nullable().optional(),
  label: trimmed(80),
  seats: z.int().min(1).max(200),
  vehicleId: IdSchema.nullable().default(null),
});
export type TripBusInput = z.infer<typeof TripBusInputSchema>;

export const TripGroupInputSchema = z.strictObject({
  id: IdSchema.nullable().optional(),
  busIndex: z.int().min(0).max(19),
  label: trimmed(80),
  staffProfileId: IdSchema,
});
export type TripGroupInput = z.infer<typeof TripGroupInputSchema>;

export const TripGroupsPlanInputSchema = z
  .strictObject({
    tripVersion: z.int().min(1),
    buses: z.array(TripBusInputSchema).min(1).max(20),
    groups: z.array(TripGroupInputSchema).max(50).default([]),
  })
  .refine((p) => p.groups.every((g) => g.busIndex < p.buses.length), {
    path: ["groups"],
    message: "Group busIndex out of bounds",
  });
export type TripGroupsPlanInput = z.infer<typeof TripGroupsPlanInputSchema>;

export const TripPlacementInputSchema = z
  .strictObject({
    tripVersion: z.int().min(1),
    personKind: JourneyPersonKindSchema,
    personRefId: IdSchema,
    busId: IdSchema,
    groupId: IdSchema.nullable().default(null),
  })
  .refine((p) => p.personKind !== "learner" || p.groupId !== null, {
    path: ["groupId"],
    message: "Learners require a group",
  });
export type TripPlacementInput = z.infer<typeof TripPlacementInputSchema>;

export const StudentLeaderSetupInputSchema = z
  .strictObject({
    tripVersion: z.int().min(1),
    learnerId: IdSchema.nullable(),
    minimumAge: z.int().min(1).max(99).nullable(),
    active: z.boolean(),
  })
  .refine((s) => (s.learnerId === null) === (s.minimumAge === null), {
    path: ["minimumAge"],
    message: "learnerId and minimumAge must be set together",
  })
  .refine((s) => !s.active || s.learnerId !== null, {
    path: ["learnerId"],
    message: "Active student leader requires a learner",
  });
export type StudentLeaderSetupInput = z.infer<typeof StudentLeaderSetupInputSchema>;

export const StudentLeaderMarkInputSchema = z.strictObject({
  tripId: IdSchema,
  tripVersion: z.int().min(1),
  busId: IdSchema,
  checkpointId: IdSchema,
  riderLearnerId: IdSchema,
  event: StudentLeaderEventSchema,
  recordedAt: UtcDateTimeSchema,
  clientId: z.uuid(),
});
export type StudentLeaderMarkInput = z.infer<typeof StudentLeaderMarkInputSchema>;

export const StudentLeaderConfirmInputSchema = z.strictObject({
  deviceId: IdSchema,
});
export type StudentLeaderConfirmInput = z.infer<typeof StudentLeaderConfirmInputSchema>;

export const TripBusSchema = z.strictObject({
  id: IdSchema,
  position: z.int().min(0).max(19),
  label: trimmed(80),
  seats: z.int().min(1).max(200),
  usedSeats: z.int().min(0),
  vehicleId: IdSchema.nullable(),
  studentLeaderLearnerId: IdSchema.nullable(),
  studentLeaderName: trimmed(200).nullable(),
  studentLeaderMinAge: z.int().min(1).max(99).nullable(),
  studentLeaderActive: z.boolean(),
});
export type TripBus = z.infer<typeof TripBusSchema>;

export const TripGroupSchema = z.strictObject({
  id: IdSchema,
  busId: IdSchema,
  position: z.int().min(0).max(49),
  label: trimmed(80),
  staffProfileId: IdSchema,
  staffName: trimmed(200),
});
export type TripGroup = z.infer<typeof TripGroupSchema>;

export const TripPlacementSchema = z.strictObject({
  personKind: JourneyPersonKindSchema,
  personRefId: IdSchema,
  name: trimmed(200),
  busId: IdSchema,
  busLabel: trimmed(80),
  groupId: IdSchema.nullable(),
  groupLabel: trimmed(80).nullable(),
  effectiveAt: UtcDateTimeSchema,
});
export type TripPlacement = z.infer<typeof TripPlacementSchema>;

export const OwnPlacementSchema = z.strictObject({
  learnerId: IdSchema,
  busLabel: trimmed(80),
  groupLabel: trimmed(80).nullable(),
  /** Set only for the student who leads this bus today; opens their own list. */
  leaderBusId: IdSchema.nullable(),
});
export type OwnPlacement = z.infer<typeof OwnPlacementSchema>;

export const PendingLeaderMarkSchema = z.strictObject({
  id: IdSchema,
  busId: IdSchema,
  busLabel: trimmed(80),
  checkpointId: IdSchema,
  checkpointName: trimmed(100),
  riderLearnerId: IdSchema,
  riderName: trimmed(200),
  event: StudentLeaderEventSchema,
  recordedAt: UtcDateTimeSchema,
});
export type PendingLeaderMark = z.infer<typeof PendingLeaderMarkSchema>;

export const TripGroupsViewSchema = z.strictObject({
  tripId: IdSchema,
  tripVersion: z.int().min(1),
  canManage: z.boolean(),
  buses: z.array(TripBusSchema),
  groups: z.array(TripGroupSchema),
  placements: z.array(TripPlacementSchema),
  unplacedCount: z.int().min(0),
  pendingLeaderMarks: z.array(PendingLeaderMarkSchema),
  ownPlacements: z.array(OwnPlacementSchema),
});
export type TripGroupsView = z.infer<typeof TripGroupsViewSchema>;

export const StudentBusCheckpointSchema = z.strictObject({
  id: IdSchema,
  name: trimmed(100),
  kind: trimmed(30),
});
export type StudentBusCheckpoint = z.infer<typeof StudentBusCheckpointSchema>;

export const StudentBusRiderSchema = z.strictObject({
  learnerId: IdSchema,
  name: trimmed(200),
  events: z.array(StudentLeaderEventSchema),
});
export type StudentBusRider = z.infer<typeof StudentBusRiderSchema>;

export const StudentBusListSchema = z.strictObject({
  tripId: IdSchema,
  tripVersion: z.int().min(1),
  busId: IdSchema,
  busLabel: trimmed(80),
  checkpoints: z.array(StudentBusCheckpointSchema),
  riders: z.array(StudentBusRiderSchema),
});
export type StudentBusList = z.infer<typeof StudentBusListSchema>;

export const StudentMarkReceiptSchema = z.strictObject({
  id: IdSchema,
});
export type StudentMarkReceipt = z.infer<typeof StudentMarkReceiptSchema>;
