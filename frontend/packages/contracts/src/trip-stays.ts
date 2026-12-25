import { z } from "zod";
import { IdSchema, IsoDateSchema } from "./common";
import { JourneyPersonKindSchema } from "./journey";

/**
 * M66 overnight stays (NEX-833, ENH-M66-006): rooms per stay place, append-only room placements
 * from a given night with a fixed change-reason list (no free text, no health reasons), night
 * duty staff, and night/morning check summaries reusing NEX-831 checkpoints.
 */

const trimmed = (max: number) => z.string().trim().min(1).max(max);

export const RoomOccupantKindSchema = z.enum(["learner", "staff"]);
export type RoomOccupantKind = z.infer<typeof RoomOccupantKindSchema>;

export const RoomChangeReasonSchema = z.enum([
  "rebalance",
  "supervision",
  "maintenance",
  "family_request",
  "other",
]);
export type RoomChangeReason = z.infer<typeof RoomChangeReasonSchema>;

export const StayCheckKindSchema = z.enum(["night_check", "morning_check"]);
export type StayCheckKind = z.infer<typeof StayCheckKindSchema>;

export const TripStayRoomInputSchema = z.strictObject({
  stayPlace: trimmed(100),
  label: trimmed(60),
  beds: z.int().min(1).max(30),
  occupantKind: RoomOccupantKindSchema,
});
export type TripStayRoomInput = z.infer<typeof TripStayRoomInputSchema>;

export const TripNightDutyInputSchema = z
  .strictObject({
    night: IsoDateSchema,
    staffProfileIds: z.array(IdSchema).max(20),
  })
  .superRefine((d, ctx) => {
    if (new Set(d.staffProfileIds).size !== d.staffProfileIds.length) {
      ctx.addIssue({ code: "custom", path: ["staffProfileIds"], message: "Staff must be unique" });
    }
  });
export type TripNightDutyInput = z.infer<typeof TripNightDutyInputSchema>;

export const TripStaysPlanInputSchema = z
  .strictObject({
    tripVersion: z.int().min(1),
    rooms: z.array(TripStayRoomInputSchema).min(1).max(100).nullable().optional(),
    duties: z.array(TripNightDutyInputSchema).max(60).default([]),
  })
  .superRefine((plan, ctx) => {
    if (plan.rooms) {
      const seen = new Set<string>();
      for (const r of plan.rooms) {
        const key = `${r.stayPlace.toLowerCase()}\u0000${r.label.toLowerCase()}`;
        if (seen.has(key)) {
          ctx.addIssue({ code: "custom", path: ["rooms"], message: "Rooms must be unique" });
          break;
        }
        seen.add(key);
      }
    }
    const nights = plan.duties.map((d) => d.night);
    if (new Set(nights).size !== nights.length) {
      ctx.addIssue({ code: "custom", path: ["duties"], message: "Nights must be unique" });
    }
  });
export type TripStaysPlanInput = z.infer<typeof TripStaysPlanInputSchema>;

export const TripRoomPlacementInputSchema = z.strictObject({
  tripVersion: z.int().min(1),
  personKind: JourneyPersonKindSchema,
  personRefId: IdSchema,
  roomId: IdSchema,
  fromNight: IsoDateSchema,
  changeReason: RoomChangeReasonSchema.nullable().optional(),
});
export type TripRoomPlacementInput = z.infer<typeof TripRoomPlacementInputSchema>;

export const TripStayRoomSchema = z.strictObject({
  id: IdSchema,
  position: z.int().min(0).max(99),
  stayPlace: trimmed(100),
  label: trimmed(60),
  beds: z.int().min(1).max(30),
  occupantKind: RoomOccupantKindSchema,
});
export type TripStayRoom = z.infer<typeof TripStayRoomSchema>;

export const TripStayDutyStaffSchema = z.strictObject({
  staffProfileId: IdSchema,
  name: trimmed(200),
});
export type TripStayDutyStaff = z.infer<typeof TripStayDutyStaffSchema>;

export const TripStayOccupantSchema = z.strictObject({
  personKind: JourneyPersonKindSchema,
  personRefId: IdSchema,
  name: trimmed(200),
});
export type TripStayOccupant = z.infer<typeof TripStayOccupantSchema>;

export const TripStayNightRoomSchema = z.strictObject({
  roomId: IdSchema,
  stayPlace: trimmed(100),
  label: trimmed(60),
  beds: z.int().min(1).max(30),
  occupantKind: RoomOccupantKindSchema,
  occupants: z.array(TripStayOccupantSchema),
});
export type TripStayNightRoom = z.infer<typeof TripStayNightRoomSchema>;

export const TripStayUnassignedLearnerSchema = z.strictObject({
  learnerId: IdSchema,
  name: trimmed(200),
});
export type TripStayUnassignedLearner = z.infer<typeof TripStayUnassignedLearnerSchema>;

export const TripStayRoomCountSchema = z.strictObject({
  roomId: IdSchema,
  stayPlace: trimmed(100),
  label: trimmed(60),
  occupantKind: RoomOccupantKindSchema,
  expectedCount: z.int().min(0),
  confirmedCount: z.int().min(0),
  missingCount: z.int().min(0),
});
export type TripStayRoomCount = z.infer<typeof TripStayRoomCountSchema>;

export const TripStayCheckSummarySchema = z.strictObject({
  checkpointId: IdSchema,
  kind: StayCheckKindSchema,
  expectedCount: z.int().min(0),
  confirmedCount: z.int().min(0),
  missingCount: z.int().min(0),
  cleared: z.boolean(),
  roomCounts: z.array(TripStayRoomCountSchema),
  unassignedExpected: z.int().min(0),
  unassignedConfirmed: z.int().min(0),
});
export type TripStayCheckSummary = z.infer<typeof TripStayCheckSummarySchema>;

export const TripStayNightSchema = z.strictObject({
  night: IsoDateSchema,
  dutyStaff: z.array(TripStayDutyStaffSchema),
  hasDuty: z.boolean(),
  canCheck: z.boolean(),
  rooms: z.array(TripStayNightRoomSchema),
  unassignedLearners: z.array(TripStayUnassignedLearnerSchema),
  nightCheck: TripStayCheckSummarySchema.nullable(),
  morningCheck: TripStayCheckSummarySchema.nullable(),
});
export type TripStayNight = z.infer<typeof TripStayNightSchema>;

export const TripStaysViewSchema = z.strictObject({
  tripId: IdSchema,
  tripVersion: z.int().min(1),
  overnight: z.boolean(),
  timeZone: trimmed(80),
  canManage: z.boolean(),
  rooms: z.array(TripStayRoomSchema),
  nights: z.array(TripStayNightSchema),
  nightsWithoutDuty: z.array(IsoDateSchema),
  uncheckedCount: z.int().min(0),
  changeReasons: z.array(RoomChangeReasonSchema),
});
export type TripStaysView = z.infer<typeof TripStaysViewSchema>;
