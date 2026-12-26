import { z } from "zod";
import { IdSchema, IsoDateSchema, NameSchema, UtcDateTimeSchema } from "./common";

/**
 * M52 transport contracts (NEX-502, D192 rules 1, 4 and 8): routes with ordered stops, vehicles and drivers, learner
 * stop assignments, daily trips, vehicle positions from a provider-neutral tracker, offline boarding scans (L3), delay
 * alerts, and AI route and delay suggestions a person accepts (A-3…A-5).
 *
 * Only the vehicle's position is tracked. A child appears only in boarding scans and stop assignments, and no AI works
 * on an individual child's travel (D192 rule 4).
 */

const at = (value: string) => Date.parse(value);
const trimmed = (max: number) => z.string().trim().min(1).max(max);
const issue = (ctx: z.RefinementCtx, path: string, message: string) =>
  ctx.addIssue({ code: "custom", path: [path], message });
const isUnique = (values: readonly unknown[]) => new Set(values).size === values.length;

export const LatitudeSchema = z.number().min(-90).max(90);
export const LongitudeSchema = z.number().min(-180).max(180);
const ClockTimeSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, { message: "Must be HH:MM (24-hour)" });
const PlateSchema = z
  .string()
  .regex(/^[A-Z0-9][A-Z0-9 -]{1,14}$/, { message: "Uppercase plate, 2–15 characters" });

export const RouteDirectionSchema = z.enum(["to_campus", "from_campus"]);
export type RouteDirection = z.infer<typeof RouteDirectionSchema>;

export const RouteStopSchema = z.strictObject({
  id: IdSchema,
  name: trimmed(80),
  order: z.int().min(1).max(60),
  scheduledTime: ClockTimeSchema,
  latitude: LatitudeSchema,
  longitude: LongitudeSchema,
});
export type RouteStop = z.infer<typeof RouteStopSchema>;

/** Stops saved before places could be set are at 0, 0 (open sea). They count as "not set" everywhere (NEX-875). */
export const hasLocation = (stop: Pick<RouteStop, "latitude" | "longitude">): boolean =>
  stop.latitude !== 0 || stop.longitude !== 0;

export const TransportRouteInputSchema = z
  .strictObject({
    campusId: IdSchema,
    code: z
      .string()
      .regex(/^[A-Z0-9][A-Z0-9-]{0,15}$/, { message: "Uppercase code, A–Z 0–9 and -" }),
    name: NameSchema,
    direction: RouteDirectionSchema,
    stops: z.array(RouteStopSchema).min(2).max(60),
    active: z.boolean(),
  })
  .superRefine((route, ctx) => {
    if (!isUnique(route.stops.map((s) => s.id))) issue(ctx, "stops", "stop ids must be unique");
    if (!isUnique(route.stops.map((s) => s.order)))
      issue(ctx, "stops", "stop orders must be unique");
    const byOrder = [...route.stops].sort((a, b) => a.order - b.order);
    if (byOrder.some((stop, i) => i > 0 && stop.scheduledTime < byOrder[i - 1]!.scheduledTime)) {
      issue(ctx, "stops", "scheduled times must not go backwards along the route");
    }
  });
export type TransportRouteInput = z.infer<typeof TransportRouteInputSchema>;
export const TransportRouteSchema = TransportRouteInputSchema.safeExtend({
  id: IdSchema,
  tenantId: IdSchema,
});
export type TransportRoute = z.infer<typeof TransportRouteSchema>;

export const VehicleKindSchema = z.enum(["bus", "minibus", "van", "car"]);
export type VehicleKind = z.infer<typeof VehicleKindSchema>;

export const VehicleSchema = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  plate: PlateSchema,
  seats: z.int().min(4).max(90),
  kind: VehicleKindSchema,
  /** Provider-neutral tracker name (D192 rule 8); null when the vehicle has none. */
  trackerProvider: trimmed(40).nullable(),
  fitnessCertificateExpiresOn: IsoDateSchema.nullable(),
  active: z.boolean(),
});
export type Vehicle = z.infer<typeof VehicleSchema>;

export const DriverAssignmentInputSchema = z
  .strictObject({
    vehicleId: IdSchema,
    driverStaffProfileId: IdSchema,
    attendantStaffProfileId: IdSchema.nullable(),
    validFrom: IsoDateSchema,
    validTo: IsoDateSchema.nullable(),
  })
  .superRefine((a, ctx) => {
    if (a.attendantStaffProfileId === a.driverStaffProfileId) {
      issue(ctx, "attendantStaffProfileId", "The attendant cannot be the driver");
    }
    if (a.validTo !== null && a.validTo < a.validFrom)
      issue(ctx, "validTo", "validTo is before validFrom");
  });
export type DriverAssignmentInput = z.infer<typeof DriverAssignmentInputSchema>;
export const DriverAssignmentSchema = DriverAssignmentInputSchema.safeExtend({
  id: IdSchema,
  tenantId: IdSchema,
});
export type DriverAssignment = z.infer<typeof DriverAssignmentSchema>;

export const StopAssignmentInputSchema = z
  .strictObject({
    learnerId: IdSchema,
    routeId: IdSchema,
    stopId: IdSchema,
    validFrom: IsoDateSchema,
    validTo: IsoDateSchema.nullable(),
  })
  .refine((a) => a.validTo === null || a.validTo >= a.validFrom, {
    message: "validTo is before validFrom",
    path: ["validTo"],
  });
export type StopAssignmentInput = z.infer<typeof StopAssignmentInputSchema>;
export const StopAssignmentSchema = StopAssignmentInputSchema.safeExtend({
  id: IdSchema,
  tenantId: IdSchema,
  createdAt: UtcDateTimeSchema,
});
export type StopAssignment = z.infer<typeof StopAssignmentSchema>;

export const TransportTripStatusSchema = z.enum(["scheduled", "running", "completed", "cancelled"]);
export type TransportTripStatus = z.infer<typeof TransportTripStatusSchema>;

export const TransportTripSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    routeId: IdSchema,
    vehicleId: IdSchema,
    date: IsoDateSchema,
    status: TransportTripStatusSchema,
    /** Set iff `running` or `completed`. */
    startedAt: UtcDateTimeSchema.nullable(),
    /** Set iff `completed`; not before `startedAt`. */
    endedAt: UtcDateTimeSchema.nullable(),
    delayMinutes: z.int().min(0).max(600).nullable(),
  })
  .superRefine((trip, ctx) => {
    const started = trip.status === "running" || trip.status === "completed";
    if (started !== (trip.startedAt !== null))
      issue(ctx, "startedAt", "startedAt is set iff running or completed");
    if ((trip.status === "completed") !== (trip.endedAt !== null)) {
      issue(ctx, "endedAt", "endedAt is set iff completed");
    }
    if (trip.startedAt !== null && trip.endedAt !== null && at(trip.endedAt) < at(trip.startedAt)) {
      issue(ctx, "endedAt", "endedAt is before startedAt");
    }
  });
export type TransportTrip = z.infer<typeof TransportTripSchema>;

/** A vehicle's position from its tracker. It carries no learner field (D192 rule 4). */
export const VehiclePositionSchema = z.strictObject({
  vehicleId: IdSchema,
  tripId: IdSchema,
  at: UtcDateTimeSchema,
  latitude: LatitudeSchema,
  longitude: LongitudeSchema,
  speedKph: z.number().min(0).max(200).nullable(),
});
export type VehiclePosition = z.infer<typeof VehiclePositionSchema>;

export const BoardingEventSchema = z.enum(["boarded", "alighted", "absent"]);
export type BoardingEvent = z.infer<typeof BoardingEventSchema>;

/** A learner getting on or off, or marked absent (L3, append-only; recorded on the bus device). */
export const BoardingScanSchema = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  tripId: IdSchema,
  learnerId: IdSchema,
  stopId: IdSchema,
  event: BoardingEventSchema,
  method: z.enum(["card", "qr", "manual"]),
  at: UtcDateTimeSchema,
  clientId: z.uuid(),
  deviceId: IdSchema.nullable(),
  recordedByStaffProfileId: IdSchema,
});
export type BoardingScan = z.infer<typeof BoardingScanSchema>;

export const DelayAlertSchema = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  tripId: IdSchema,
  delayMinutes: z.int().min(1).max(600),
  message: trimmed(300),
  sentAt: UtcDateTimeSchema,
  sentByStaffProfileId: IdSchema,
  /** Guardians the alert was meant for. */
  recipients: z.int().min(0),
  /** Guardians reached, and not reached, so far; counted from the delivery log and never stored (D279). */
  delivered: z.int().min(0),
  failed: z.int().min(0),
});
export type DelayAlert = z.infer<typeof DelayAlertSchema>;

export const RouteSuggestionKindSchema = z.enum(["reorder_stops", "delay_prediction"]);
export type RouteSuggestionKind = z.infer<typeof RouteSuggestionKindSchema>;

export const RouteSuggestionDecisionSchema = z.enum(["pending", "accepted", "edited", "rejected"]);
export type RouteSuggestionDecision = z.infer<typeof RouteSuggestionDecisionSchema>;

/** AI route suggestion from vehicle positions, traffic and timetables only — never a child's travel. */
export const RouteSuggestionSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    routeId: IdSchema,
    kind: RouteSuggestionKindSchema,
    aiGenerated: z.literal(true),
    summary: trimmed(500),
    reasons: z.array(trimmed(300)).min(1).max(5),
    decision: RouteSuggestionDecisionSchema,
    decidedByStaffProfileId: IdSchema.nullable(),
    decidedAt: UtcDateTimeSchema.nullable(),
    createdAt: UtcDateTimeSchema,
  })
  .superRefine((s, ctx) => {
    const decided = s.decision !== "pending";
    if (decided !== (s.decidedByStaffProfileId !== null) || decided !== (s.decidedAt !== null)) {
      issue(ctx, "decidedAt", "decider and decidedAt are set iff the suggestion is decided");
    }
    if (s.decidedAt !== null && at(s.decidedAt) < at(s.createdAt)) {
      issue(ctx, "decidedAt", "decidedAt is before createdAt");
    }
  });
export type RouteSuggestion = z.infer<typeof RouteSuggestionSchema>;

export const VehicleInputSchema = VehicleSchema.omit({ id: true, tenantId: true });
export type VehicleInput = z.infer<typeof VehicleInputSchema>;

/** The time of the tap and the replay identity: a trip may start or end without a signal (L3, D279). */
const tap = {
  at: UtcDateTimeSchema,
  clientId: z.uuid(),
  deviceId: IdSchema.nullable(),
};

export const TripStatusInputSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("start"), ...tap }),
  z.strictObject({
    action: z.literal("end"),
    delayMinutes: z.int().min(0).max(600).nullable(),
    ...tap,
  }),
  z.strictObject({ action: z.literal("cancel") }),
]);
export type TripStatusInput = z.infer<typeof TripStatusInputSchema>;

export const BoardingScanInputSchema = BoardingScanSchema.omit({
  id: true,
  tenantId: true,
  recordedByStaffProfileId: true,
}).extend({ deviceId: IdSchema });
export type BoardingScanInput = z.infer<typeof BoardingScanInputSchema>;

export const DelayAlertInputSchema = DelayAlertSchema.pick({
  tripId: true,
  delayMinutes: true,
  message: true,
});
export type DelayAlertInput = z.infer<typeof DelayAlertInputSchema>;

export const RouteSuggestionDecisionInputSchema = z.strictObject({
  decision: z.enum(["accepted", "edited", "rejected"]),
});
export type RouteSuggestionDecisionInput = z.infer<typeof RouteSuggestionDecisionInputSchema>;

export const DailyTripsInputSchema = z
  .strictObject({
    routeId: IdSchema,
    vehicleId: IdSchema,
    driverStaffProfileId: IdSchema,
    startsOn: IsoDateSchema,
    endsOn: IsoDateSchema,
    replaceTripId: IdSchema.nullable(),
  })
  .superRefine((input, ctx) => {
    const days = (Date.parse(input.endsOn) - Date.parse(input.startsOn)) / 86400000;
    if (days < 0 || days > 30 || (input.replaceTripId !== null && days !== 0))
      issue(ctx, "endsOn", "Choose up to 31 days or one replacement day");
  });
export type DailyTripsInput = z.infer<typeof DailyTripsInputSchema>;
export const DailyTripsResultSchema = z.strictObject({
  id: IdSchema,
  scheduled: z.int().nonnegative(),
  skipped: z.int().nonnegative(),
  missing: z.int().nonnegative(),
});
