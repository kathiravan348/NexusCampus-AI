import { z } from "zod";
import { IdSchema, IsoDateSchema, UtcDateTimeSchema } from "./common";

/**
 * M66 long journeys and hired buses (NEX-835, ENH-M52-013, D22, D132, D333 (5)):
 * planned rest/meal/driver-change stops (with optional NEX-831 checkpoint creation),
 * primary/relief drivers with overlap checks, institution driving rules (no built-in defaults),
 * hired-bus vehicle & five-paper departure gate, audited sealed driver contact reads, and
 * learner-free driver sheets.
 */

const trimmed = (max: number) => z.string().trim().min(1).max(max);
const plateSchema = z.string().regex(/^[A-Z0-9][A-Z0-9 -]{1,14}$/);
const phoneSchema = z.string().regex(/^\+[1-9][0-9]{6,14}$/);
const last4Schema = z.string().regex(/^[A-Za-z0-9]{4}$/);

export const TravelStopKindSchema = z.enum(["rest", "meal", "driver_change"]);
export type TravelStopKind = z.infer<typeof TravelStopKindSchema>;

export const DriverRoleSchema = z.enum(["primary", "relief"]);
export type DriverRole = z.infer<typeof DriverRoleSchema>;

export const BusPaperKindSchema = z.enum([
  "registration",
  "insurance",
  "permit",
  "fitness",
  "driver_licence",
]);
export type BusPaperKind = z.infer<typeof BusPaperKindSchema>;

export const DrivingRuleStatusSchema = z.enum(["unconfigured", "within_rule", "breaches_found"]);
export type DrivingRuleStatus = z.infer<typeof DrivingRuleStatusSchema>;

export const DrivingBreachKindSchema = z.enum([
  "stretch_too_long",
  "break_too_short",
  "daily_limit_exceeded",
]);
export type DrivingBreachKind = z.infer<typeof DrivingBreachKindSchema>;

export const DrivingRuleInputSchema = z
  .strictObject({
    maxDriveMinutes: z.int().min(30).max(720),
    minBreakMinutes: z.int().min(5).max(240),
    maxDailyDriveMinutes: z.int().min(60).max(1440),
    source: trimmed(200),
  })
  .superRefine((r, ctx) => {
    if (r.maxDailyDriveMinutes < r.maxDriveMinutes) {
      ctx.addIssue({
        code: "custom",
        path: ["maxDailyDriveMinutes"],
        message: "Daily limit must be at least max continuous drive",
      });
    }
  });
export type DrivingRuleInput = z.infer<typeof DrivingRuleInputSchema>;

export const TripBusStopInputSchema = z.strictObject({
  kind: TravelStopKindSchema,
  place: trimmed(100),
  plannedAt: UtcDateTimeSchema,
  minutes: z.int().min(5).max(480),
  createCheckpoint: z.boolean().default(false),
});
export type TripBusStopInput = z.infer<typeof TripBusStopInputSchema>;

export const TripBusDriverInputSchema = z
  .strictObject({
    role: DriverRoleSchema,
    staffProfileId: IdSchema.nullable().default(null),
    startsAt: UtcDateTimeSchema,
    endsAt: UtcDateTimeSchema,
  })
  .superRefine((d, ctx) => {
    if (Date.parse(d.endsAt) <= Date.parse(d.startsAt)) {
      ctx.addIssue({ code: "custom", path: ["endsAt"], message: "End must be after start" });
    }
  });
export type TripBusDriverInput = z.infer<typeof TripBusDriverInputSchema>;

export const TripBusTravelPlanInputSchema = z
  .strictObject({
    tripVersion: z.int().min(1),
    /** Left out: the bus keeps its school vehicle. Null: it has none. */
    vehicleId: IdSchema.nullable().optional(),
    schoolPhone: phoneSchema.nullable().optional(),
    stops: z.array(TripBusStopInputSchema).max(50).default([]),
    drivers: z.array(TripBusDriverInputSchema).max(20).default([]),
  })
  .superRefine((plan, ctx) => {
    for (let i = 1; i < plan.stops.length; i++) {
      if (Date.parse(plan.stops[i]!.plannedAt) < Date.parse(plan.stops[i - 1]!.plannedAt)) {
        ctx.addIssue({ code: "custom", path: ["stops"], message: "Stops must be in order" });
        break;
      }
    }
  });
export type TripBusTravelPlanInput = z.infer<typeof TripBusTravelPlanInputSchema>;

export const TripBusPaperInputSchema = z.strictObject({
  kind: BusPaperKindSchema,
  last4: last4Schema,
  validUntil: IsoDateSchema,
});
export type TripBusPaperInput = z.infer<typeof TripBusPaperInputSchema>;

export const HiredBusInputSchema = z
  .strictObject({
    tripVersion: z.int().min(1),
    company: trimmed(120),
    plate: plateSchema,
    seats: z.int().min(1).max(200),
    driverName: trimmed(120),
    driverPhone: phoneSchema,
    schoolPhone: phoneSchema.nullable().optional(),
    papers: z.array(TripBusPaperInputSchema).max(5).default([]),
  })
  .superRefine((h, ctx) => {
    const kinds = h.papers.map((p) => p.kind);
    if (new Set(kinds).size !== kinds.length) {
      ctx.addIssue({ code: "custom", path: ["papers"], message: "Duplicate paper kinds" });
    }
  });
export type HiredBusInput = z.infer<typeof HiredBusInputSchema>;

export const DrivingRuleSchema = z.strictObject({
  institutionId: IdSchema,
  maxDriveMinutes: z.int().min(30).max(720),
  minBreakMinutes: z.int().min(5).max(240),
  maxDailyDriveMinutes: z.int().min(60).max(1440),
  source: trimmed(200),
  verifiedByStaffProfileId: IdSchema,
  verifiedByName: trimmed(200),
  verifiedAt: UtcDateTimeSchema,
});
export type DrivingRule = z.infer<typeof DrivingRuleSchema>;

export const DrivingBreachSchema = z.strictObject({
  busId: IdSchema,
  busLabel: trimmed(80),
  kind: DrivingBreachKindSchema,
  /** Null for a hired driver: the name is sealed, so the screen says "hired driver". */
  driverLabel: trimmed(200).nullable(),
  driverRole: DriverRoleSchema,
  actualMinutes: z.int().min(0),
  limitMinutes: z.int().min(1),
  source: trimmed(200),
});
export type DrivingBreach = z.infer<typeof DrivingBreachSchema>;

export const TripBusStopSchema = z.strictObject({
  id: IdSchema,
  position: z.int().min(0).max(49),
  kind: TravelStopKindSchema,
  place: trimmed(100),
  plannedAt: UtcDateTimeSchema,
  minutes: z.int().min(5).max(480),
  checkpointId: IdSchema.nullable(),
});
export type TripBusStop = z.infer<typeof TripBusStopSchema>;

export const TripBusDriverSchema = z.strictObject({
  id: IdSchema,
  position: z.int().min(0).max(19),
  role: DriverRoleSchema,
  staffProfileId: IdSchema.nullable(),
  driverName: trimmed(200).nullable(),
  startsAt: UtcDateTimeSchema,
  endsAt: UtcDateTimeSchema,
});
export type TripBusDriver = z.infer<typeof TripBusDriverSchema>;

export const TripBusPaperSchema = z.strictObject({
  kind: BusPaperKindSchema,
  last4: last4Schema,
  validUntil: IsoDateSchema,
  validForReturn: z.boolean(),
  checkedByName: trimmed(200),
  checkedAt: UtcDateTimeSchema,
});
export type TripBusPaper = z.infer<typeof TripBusPaperSchema>;

export const HiredBusSummarySchema = z.strictObject({
  company: trimmed(120),
  plate: plateSchema,
  seats: z.int().min(1).max(200),
  hasDriverContact: z.boolean(),
  papers: z.array(TripBusPaperSchema),
  missingPapers: z.array(BusPaperKindSchema),
  expiredPapers: z.array(BusPaperKindSchema),
  readyForDeparture: z.boolean(),
});
export type HiredBusSummary = z.infer<typeof HiredBusSummarySchema>;

export const TripBusTravelSchema = z.strictObject({
  busId: IdSchema,
  label: trimmed(80),
  seats: z.int().min(1).max(200),
  isHired: z.boolean(),
  vehicleId: IdSchema.nullable(),
  ownVehiclePlate: plateSchema.nullable(),
  ownFitnessExpiresOn: IsoDateSchema.nullable(),
  ownFitnessValid: z.boolean().nullable(),
  schoolPhone: phoneSchema.nullable(),
  stops: z.array(TripBusStopSchema),
  drivers: z.array(TripBusDriverSchema),
  hired: HiredBusSummarySchema.nullable(),
  readyForDeparture: z.boolean(),
});
export type TripBusTravel = z.infer<typeof TripBusTravelSchema>;

export const TripTravelViewSchema = z.strictObject({
  tripId: IdSchema,
  tripVersion: z.int().min(1),
  returnDate: IsoDateSchema,
  timeZone: trimmed(80),
  canManage: z.boolean(),
  canEditRule: z.boolean(),
  drivingRule: DrivingRuleSchema.nullable(),
  ruleStatus: DrivingRuleStatusSchema,
  breaches: z.array(DrivingBreachSchema),
  buses: z.array(TripBusTravelSchema),
  allBusesReady: z.boolean(),
});
export type TripTravelView = z.infer<typeof TripTravelViewSchema>;

export const HiredDriverContactSchema = z.strictObject({
  busId: IdSchema,
  busLabel: trimmed(80),
  company: trimmed(120),
  plate: plateSchema,
  driverName: trimmed(120).nullable(),
  driverPhone: phoneSchema.nullable(),
});
export type HiredDriverContact = z.infer<typeof HiredDriverContactSchema>;

export const HiredDriverContactsSchema = z.strictObject({
  tripId: IdSchema,
  tripVersion: z.int().min(1),
  items: z.array(HiredDriverContactSchema),
});
export type HiredDriverContacts = z.infer<typeof HiredDriverContactsSchema>;

export const DriverSheetStopSchema = z.strictObject({
  kind: TravelStopKindSchema,
  place: trimmed(100),
  plannedAt: UtcDateTimeSchema,
  minutes: z.int().min(5).max(480),
});
export type DriverSheetStop = z.infer<typeof DriverSheetStopSchema>;

export const TripDriverSheetSchema = z.strictObject({
  tripTitle: trimmed(200),
  busLabel: trimmed(80),
  destination: trimmed(200),
  departsAt: UtcDateTimeSchema,
  returnsAt: UtcDateTimeSchema,
  timeZone: trimmed(80),
  schoolName: trimmed(200),
  schoolPhone: phoneSchema.nullable(),
  stops: z.array(DriverSheetStopSchema),
});
export type TripDriverSheet = z.infer<typeof TripDriverSheetSchema>;
