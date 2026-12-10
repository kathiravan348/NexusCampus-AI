import { z } from "zod";
import { IdSchema, UtcDateTimeSchema } from "./common";
import {
  MaintenanceCategorySchema,
  MaintenancePrioritySchema,
  MaintenanceTicketStatusSchema,
  MaintenanceTriageDecisionSchema,
  compareFacilityInstants,
  withinFacilityBookingLimit,
} from "./facilities";

export const FacilityBookingInputSchema = z
  .strictObject({
    roomId: IdSchema,
    purpose: z.string().trim().min(1).max(200),
    startsAt: UtcDateTimeSchema,
    endsAt: UtcDateTimeSchema,
    attendees: z.int().min(1).max(5000).nullable(),
  })
  .refine(({ startsAt, endsAt }) => compareFacilityInstants(endsAt, startsAt) > 0, {
    message: "endsAt must be after startsAt",
    path: ["endsAt"],
  })
  .refine(({ startsAt, endsAt }) => withinFacilityBookingLimit(startsAt, endsAt), {
    message: "endsAt cannot be more than 14 days after startsAt",
    path: ["endsAt"],
  });
export type FacilityBookingInput = z.infer<typeof FacilityBookingInputSchema>;

export const FacilityBookingDecisionInputSchema = z
  .strictObject({
    decision: z.enum(["confirmed", "rejected"]),
    rejectionNote: z.string().trim().min(1).max(300).nullish(),
  })
  .refine(({ decision, rejectionNote }) => (rejectionNote != null) === (decision === "rejected"), {
    message: "rejectionNote is set iff decision is rejected",
    path: ["rejectionNote"],
  });
export type FacilityBookingDecisionInput = z.infer<typeof FacilityBookingDecisionInputSchema>;

export const MaintenanceTicketInputSchema = z
  .strictObject({
    clientId: z.uuid().transform((value) => value.toLowerCase()),
    roomId: IdSchema.nullable(),
    assetId: IdSchema.nullable(),
    locationText: z.string().trim().min(1).max(200).nullable(),
    category: MaintenanceCategorySchema,
    priority: MaintenancePrioritySchema,
    description: z.string().trim().min(1).max(2000),
    reportedAt: UtcDateTimeSchema,
  })
  .refine(
    ({ roomId, assetId, locationText }) =>
      roomId !== null || assetId !== null || locationText !== null,
    {
      message: "At least one of roomId, assetId or locationText is required",
      path: ["locationText"],
    },
  );
export type MaintenanceTicketInput = z.infer<typeof MaintenanceTicketInputSchema>;

export const MaintenanceTicketStatusInputSchema = z
  .strictObject({
    status: MaintenanceTicketStatusSchema.exclude(["open"]),
    assignedToStaffProfileId: IdSchema.nullish(),
    resolutionNote: z.string().trim().min(1).max(500).nullish(),
  })
  .refine(
    ({ status, assignedToStaffProfileId }) =>
      status !== "assigned" || assignedToStaffProfileId != null,
    { message: "An assignee is required when assigning", path: ["assignedToStaffProfileId"] },
  )
  .refine(({ status, resolutionNote }) => (resolutionNote != null) === (status === "resolved"), {
    message: "resolutionNote is set iff status is resolved",
    path: ["resolutionNote"],
  });
export type MaintenanceTicketStatusInput = z.infer<typeof MaintenanceTicketStatusInputSchema>;

export const MaintenanceTriageDecisionInputSchema = z
  .strictObject({
    decision: MaintenanceTriageDecisionSchema.exclude(["pending"]),
    finalCategory: MaintenanceCategorySchema.nullish(),
    finalPriority: MaintenancePrioritySchema.nullish(),
  })
  .refine(({ decision, finalCategory }) => (finalCategory != null) === (decision === "edited"), {
    message: "finalCategory is set iff decision is edited",
    path: ["finalCategory"],
  })
  .refine(({ decision, finalPriority }) => (finalPriority != null) === (decision === "edited"), {
    message: "finalPriority is set iff decision is edited",
    path: ["finalPriority"],
  });
export type MaintenanceTriageDecisionInput = z.infer<typeof MaintenanceTriageDecisionInputSchema>;
