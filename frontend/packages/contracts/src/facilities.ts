import { z } from "zod";
import { IdSchema, IsoDateSchema, UtcDateTimeSchema } from "./common";

const MAX_BOOKING_DAYS = 14;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

const unique = (values: readonly string[]) => new Set(values).size === values.length;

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

function withinMaxDays(startsAt: string, endsAt: string, days: number): boolean {
  const [startBase, startFraction] = splitInstant(startsAt);
  const [endBase, endFraction] = splitInstant(endsAt);
  const diffMs = Date.parse(`${endBase}Z`) - Date.parse(`${startBase}Z`);
  const maxMs = days * MS_PER_DAY;
  if (diffMs < maxMs) return true;
  if (diffMs > maxMs) return false;
  return compareFractions(endFraction, startFraction) <= 0;
}

const timestamps = { createdAt: UtcDateTimeSchema, updatedAt: UtcDateTimeSchema };
const timestampsInOrder = ({ createdAt, updatedAt }: { createdAt: string; updatedAt: string }) =>
  atOrAfter(updatedAt, createdAt);
const timestampIssue = { message: "updatedAt is before createdAt", path: ["updatedAt"] };

export const FacilityBookingStatusSchema = z.enum([
  "requested",
  "confirmed",
  "rejected",
  "cancelled",
]);
export type FacilityBookingStatus = z.infer<typeof FacilityBookingStatusSchema>;

/**
 * Space booking for a room (M59).
 * Overlap with the timetable or another confirmed booking is a server check.
 */
export const FacilityBookingSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    roomId: IdSchema,
    bookedByPersonId: IdSchema,
    purpose: z.string().trim().min(1).max(200),
    startsAt: UtcDateTimeSchema,
    endsAt: UtcDateTimeSchema,
    attendees: z.int().min(1).max(5000).nullable(),
    status: FacilityBookingStatusSchema,
    decidedByStaffProfileId: IdSchema.nullable(),
    decidedAt: UtcDateTimeSchema.nullable(),
    rejectionNote: z.string().trim().min(1).max(300).nullable(),
    ...timestamps,
  })
  .refine((booking) => compareInstants(booking.endsAt, booking.startsAt) > 0, {
    message: "endsAt must be after startsAt",
    path: ["endsAt"],
  })
  .refine((booking) => withinMaxDays(booking.startsAt, booking.endsAt, MAX_BOOKING_DAYS), {
    message: "endsAt cannot be more than 14 days after startsAt",
    path: ["endsAt"],
  })
  .refine(
    (booking) =>
      (booking.decidedByStaffProfileId !== null) ===
      (booking.status === "confirmed" || booking.status === "rejected"),
    {
      message: "decidedByStaffProfileId is set iff status is confirmed or rejected",
      path: ["decidedByStaffProfileId"],
    },
  )
  .refine(
    (booking) =>
      (booking.decidedAt !== null) ===
      (booking.status === "confirmed" || booking.status === "rejected"),
    {
      message: "decidedAt is set iff status is confirmed or rejected",
      path: ["decidedAt"],
    },
  )
  .refine((booking) => (booking.rejectionNote !== null) === (booking.status === "rejected"), {
    message: "rejectionNote is set iff status is rejected",
    path: ["rejectionNote"],
  })
  .refine(timestampsInOrder, timestampIssue);
export type FacilityBooking = z.infer<typeof FacilityBookingSchema>;

export const MaintenanceCategorySchema = z.enum([
  "electrical",
  "plumbing",
  "carpentry",
  "it",
  "cleaning",
  "hvac",
  "civil",
  "other",
]);
export type MaintenanceCategory = z.infer<typeof MaintenanceCategorySchema>;

export const MaintenancePrioritySchema = z.enum(["low", "normal", "high", "urgent"]);
export type MaintenancePriority = z.infer<typeof MaintenancePrioritySchema>;

export const MaintenanceTicketStatusSchema = z.enum([
  "open",
  "assigned",
  "in_progress",
  "on_hold",
  "resolved",
  "closed",
]);
export type MaintenanceTicketStatus = z.infer<typeof MaintenanceTicketStatusSchema>;

function requiresAssignee(status: MaintenanceTicketStatus): boolean {
  return (
    status === "assigned" ||
    status === "in_progress" ||
    status === "resolved" ||
    status === "closed"
  );
}

function isResolvedOrClosed(status: MaintenanceTicketStatus): boolean {
  return status === "resolved" || status === "closed";
}

/** L2 outbox maintenance ticket keyed by `clientId` for offline replay (M59). */
export const MaintenanceTicketSchema = z
  .strictObject({
    id: IdSchema,
    clientId: z.uuid(),
    tenantId: IdSchema,
    institutionId: IdSchema,
    roomId: IdSchema.nullable(),
    assetId: IdSchema.nullable(),
    locationText: z.string().trim().min(1).max(200).nullable(),
    category: MaintenanceCategorySchema,
    priority: MaintenancePrioritySchema,
    description: z.string().trim().min(1).max(2000),
    /** Opaque D126 file ids only — no storage keys or URLs. */
    photoFileIds: z.array(IdSchema).max(5).refine(unique, {
      message: "photoFileIds must be unique",
    }),
    reportedByPersonId: IdSchema,
    reportedAt: UtcDateTimeSchema,
    status: MaintenanceTicketStatusSchema,
    assignedToStaffProfileId: IdSchema.nullable(),
    resolvedAt: UtcDateTimeSchema.nullable(),
    resolutionNote: z.string().trim().min(1).max(500).nullable(),
    ...timestamps,
  })
  .refine(
    (ticket) => ticket.roomId !== null || ticket.assetId !== null || ticket.locationText !== null,
    {
      message: "At least one of roomId, assetId or locationText is required",
      path: ["locationText"],
    },
  )
  .refine(
    (ticket) => !requiresAssignee(ticket.status) || ticket.assignedToStaffProfileId !== null,
    {
      message: "assignedToStaffProfileId is required for assigned, in_progress, resolved or closed",
      path: ["assignedToStaffProfileId"],
    },
  )
  .refine((ticket) => (ticket.resolvedAt !== null) === isResolvedOrClosed(ticket.status), {
    message: "resolvedAt is set iff status is resolved or closed",
    path: ["resolvedAt"],
  })
  .refine(
    (ticket) => ticket.resolvedAt === null || atOrAfter(ticket.resolvedAt, ticket.reportedAt),
    {
      message: "resolvedAt is before reportedAt",
      path: ["resolvedAt"],
    },
  )
  .refine((ticket) => (ticket.resolutionNote !== null) === isResolvedOrClosed(ticket.status), {
    message: "resolutionNote is set iff status is resolved or closed",
    path: ["resolutionNote"],
  })
  .refine((ticket) => atOrAfter(ticket.createdAt, ticket.reportedAt), {
    message: "createdAt is before reportedAt",
    path: ["createdAt"],
  })
  .refine(timestampsInOrder, timestampIssue);
export type MaintenanceTicket = z.infer<typeof MaintenanceTicketSchema>;

/** Preventive maintenance schedule for one M57 asset or one room (M59). */
export const MaintenancePlanSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    assetId: IdSchema.nullable(),
    roomId: IdSchema.nullable(),
    title: z.string().trim().min(1).max(200),
    everyDays: z.int().min(1).max(1095),
    nextDueOn: IsoDateSchema,
    lastDoneOn: IsoDateSchema.nullable(),
    assignedToStaffProfileId: IdSchema.nullable(),
    active: z.boolean(),
    ...timestamps,
  })
  .refine((plan) => (plan.assetId !== null) !== (plan.roomId !== null), {
    message: "Exactly one of assetId or roomId must be set",
    path: ["assetId"],
  })
  .refine((plan) => plan.lastDoneOn === null || plan.lastDoneOn <= plan.nextDueOn, {
    message: "lastDoneOn cannot be after nextDueOn",
    path: ["lastDoneOn"],
  })
  .refine(timestampsInOrder, timestampIssue);
export type MaintenancePlan = z.infer<typeof MaintenancePlanSchema>;

export const MaintenanceTriageDecisionSchema = z.enum([
  "pending",
  "accepted",
  "edited",
  "rejected",
]);
export type MaintenanceTriageDecision = z.infer<typeof MaintenanceTriageDecisionSchema>;

/**
 * AI ticket triage suggestion (M59).
 * A person decides; triage never assigns, escalates or closes a ticket by itself (A-4, A-5).
 */
export const MaintenanceAiTriageSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    ticketId: IdSchema,
    aiGenerated: z.literal(true),
    suggestedCategory: MaintenanceCategorySchema,
    suggestedPriority: MaintenancePrioritySchema,
    reasons: z.array(z.string().trim().min(1).max(300)).min(1).max(5),
    createdAt: UtcDateTimeSchema,
    decision: MaintenanceTriageDecisionSchema,
    finalCategory: MaintenanceCategorySchema.nullable(),
    finalPriority: MaintenancePrioritySchema.nullable(),
    decidedByStaffProfileId: IdSchema.nullable(),
    decidedAt: UtcDateTimeSchema.nullable(),
  })
  .refine((triage) => (triage.finalCategory !== null) === (triage.decision === "edited"), {
    message: "finalCategory is set iff decision is edited",
    path: ["finalCategory"],
  })
  .refine((triage) => (triage.finalPriority !== null) === (triage.decision === "edited"), {
    message: "finalPriority is set iff decision is edited",
    path: ["finalPriority"],
  })
  .refine(
    (triage) => (triage.decidedByStaffProfileId !== null) === (triage.decision !== "pending"),
    {
      message: "decidedByStaffProfileId is set iff decision is not pending",
      path: ["decidedByStaffProfileId"],
    },
  )
  .refine((triage) => (triage.decidedAt !== null) === (triage.decision !== "pending"), {
    message: "decidedAt is set iff decision is not pending",
    path: ["decidedAt"],
  })
  .refine((triage) => triage.decidedAt === null || atOrAfter(triage.decidedAt, triage.createdAt), {
    message: "decidedAt is before createdAt",
    path: ["decidedAt"],
  });
export type MaintenanceAiTriage = z.infer<typeof MaintenanceAiTriageSchema>;

export { compareInstants as compareFacilityInstants };

export function withinFacilityBookingLimit(startsAt: string, endsAt: string): boolean {
  return withinMaxDays(startsAt, endsAt, MAX_BOOKING_DAYS);
}
