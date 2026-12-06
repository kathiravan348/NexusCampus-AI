import { z } from "zod";
import { IdSchema, NameSchema, UtcDateTimeSchema } from "./common";

const unique = (values: readonly string[]) => new Set(values).size === values.length;

// Fixed-width UTC seconds sort lexically. Pad fractions to preserve their full precision.
function atOrAfter(later: string, earlier: string): boolean {
  const [laterSeconds = "", laterFraction = ""] = later.slice(0, -1).split(".", 2);
  const [earlierSeconds = "", earlierFraction = ""] = earlier.slice(0, -1).split(".", 2);
  if (laterSeconds !== earlierSeconds) return laterSeconds > earlierSeconds;
  const precision = Math.max(laterFraction.length, earlierFraction.length);
  return laterFraction.padEnd(precision, "0") >= earlierFraction.padEnd(precision, "0");
}

const timestamps = { createdAt: UtcDateTimeSchema, updatedAt: UtcDateTimeSchema };
const validUpdate = ({ createdAt, updatedAt }: { createdAt: string; updatedAt: string }) =>
  atOrAfter(updatedAt, createdAt);
const updateIssue = { message: "updatedAt is before createdAt", path: ["updatedAt"] };

const RequestPrioritySchema = z.enum(["low", "normal", "high", "urgent"]);
const RequestStatusSchema = z.enum([
  "open",
  "in_progress",
  "waiting",
  "resolved",
  "closed",
  "withdrawn",
]);

/** A catalogue entry with first-response and resolution targets. */
export const ServiceCatalogueItemSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    /** Null applies to the whole tenant. */
    institutionId: IdSchema.nullable(),
    code: z.string().regex(/^[A-Z0-9-]{2,30}$/),
    name: NameSchema,
    category: z.enum(["academic", "finance", "it", "facilities", "hr", "welfare", "other"]),
    audience: z
      .array(z.enum(["learner", "guardian", "staff", "public"]))
      .min(1)
      .max(4)
      .refine(unique, { message: "audience must be unique" }),
    ownerRoleCode: z.string().trim().min(1).max(100),
    slaFirstResponseHours: z.int().min(1).max(720),
    slaResolveHours: z.int().min(1).max(2160),
    active: z.boolean(),
    ...timestamps,
  })
  .refine((item) => item.slaResolveHours >= item.slaFirstResponseHours, {
    message: "slaResolveHours must be at least slaFirstResponseHours",
    path: ["slaResolveHours"],
  })
  .refine(validUpdate, updateIssue);
export type ServiceCatalogueItem = z.infer<typeof ServiceCatalogueItemSchema>;

/**
 * A request, complaint or grievance. Routing skips everyone in namedPersonIds.
 * The server checks each candidate staff profile's person id before routing.
 */
export const ServiceRequestSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    reference: z.string().regex(/^SR-\d{4,10}$/),
    kind: z.enum(["request", "complaint", "grievance"]),
    catalogueItemId: IdSchema.nullable(),
    /** An anonymous grievance stores no raisedByPersonId. */
    raisedByPersonId: IdSchema.nullable(),
    anonymous: z.boolean(),
    subject: z.string().trim().min(1).max(200),
    /** A grievance body is sealed by the build and never logged (V-2, D140 rule 3). */
    body: z.string().trim().min(1).max(8000),
    namedPersonIds: z.array(IdSchema).max(10).refine(unique, {
      message: "namedPersonIds must be unique",
    }),
    assignedToStaffProfileId: IdSchema.nullable(),
    priority: RequestPrioritySchema,
    status: RequestStatusSchema,
    firstRespondedAt: UtcDateTimeSchema.nullable(),
    resolvedAt: UtcDateTimeSchema.nullable(),
    dueBy: UtcDateTimeSchema,
    slaBreached: z.boolean(),
    /** Opaque D126 file ids. */
    attachmentFileIds: z.array(IdSchema).max(5).refine(unique, {
      message: "attachmentFileIds must be unique",
    }),
    ...timestamps,
  })
  .refine((request) => (request.kind === "request") === (request.catalogueItemId !== null), {
    message: "catalogueItemId is required for requests and must be null for other kinds",
    path: ["catalogueItemId"],
  })
  .refine((request) => !request.anonymous || request.kind === "grievance", {
    message: "Only grievances can be anonymous",
    path: ["anonymous"],
  })
  .refine((request) => request.anonymous === (request.raisedByPersonId === null), {
    message: "raisedByPersonId must be null only for anonymous grievances",
    path: ["raisedByPersonId"],
  })
  .refine((request) => request.kind === "grievance" || request.namedPersonIds.length === 0, {
    message: "Only grievances can name people",
    path: ["namedPersonIds"],
  })
  .refine(
    ({ assignedToStaffProfileId, namedPersonIds }) =>
      assignedToStaffProfileId === null || !namedPersonIds.includes(assignedToStaffProfileId),
    { message: "The assignee cannot be a named person", path: ["assignedToStaffProfileId"] },
  )
  .refine(
    (request) =>
      request.firstRespondedAt === null || atOrAfter(request.firstRespondedAt, request.createdAt),
    { message: "firstRespondedAt is before createdAt", path: ["firstRespondedAt"] },
  )
  .refine(
    ({ status, resolvedAt }) =>
      (status === "resolved" || status === "closed") === (resolvedAt !== null),
    { message: "resolvedAt is set iff status is resolved or closed", path: ["resolvedAt"] },
  )
  .refine(
    (request) => request.resolvedAt === null || atOrAfter(request.resolvedAt, request.createdAt),
    { message: "resolvedAt is before createdAt", path: ["resolvedAt"] },
  )
  .refine(validUpdate, updateIssue);
export type ServiceRequest = z.infer<typeof ServiceRequestSchema>;

/** An append-only service request event. A null actorPersonId identifies a system event. */
export const ServiceRequestEventSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    serviceRequestId: IdSchema,
    kind: z.enum(["comment", "status_change", "assignment", "escalation"]),
    visibility: z.enum(["requester", "internal"]),
    text: z.string().max(4000).nullable(),
    fromStatus: RequestStatusSchema.nullable(),
    toStatus: RequestStatusSchema.nullable(),
    actorPersonId: IdSchema.nullable(),
    createdAt: UtcDateTimeSchema,
  })
  .refine((event) => (event.kind === "status_change") === (event.fromStatus !== null), {
    message: "fromStatus is set iff kind is status_change",
    path: ["fromStatus"],
  })
  .refine((event) => (event.kind === "status_change") === (event.toStatus !== null), {
    message: "toStatus is set iff kind is status_change",
    path: ["toStatus"],
  });
export type ServiceRequestEvent = z.infer<typeof ServiceRequestEventSchema>;

/**
 * A suggestion never sends an answer, assigns a request or closes it by itself (A-4).
 * The server must prevent AI suggestions for grievances (D140 rule 2).
 */
export const ServiceDeskAiSuggestionSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    serviceRequestId: IdSchema,
    kind: z.enum(["triage", "answer_draft"]),
    aiGenerated: z.literal(true),
    suggestedCatalogueItemId: IdSchema.nullable(),
    suggestedPriority: RequestPrioritySchema.nullable(),
    draftText: z.string().trim().min(1).max(4000).nullable(),
    reasons: z.array(z.string().trim().min(1).max(300)).min(1).max(5),
    createdAt: UtcDateTimeSchema,
    decision: z.enum(["pending", "accepted", "edited", "rejected"]),
    decidedByStaffProfileId: IdSchema.nullable(),
    decidedAt: UtcDateTimeSchema.nullable(),
  })
  .refine(
    (suggestion) => suggestion.kind === "triage" || suggestion.suggestedCatalogueItemId === null,
    { message: "Only triage can suggest a catalogue item", path: ["suggestedCatalogueItemId"] },
  )
  .refine((suggestion) => suggestion.kind === "triage" || suggestion.suggestedPriority === null, {
    message: "Only triage can suggest a priority",
    path: ["suggestedPriority"],
  })
  .refine(({ kind, draftText }) => (kind === "answer_draft") === (draftText !== null), {
    message: "draftText is set iff kind is answer_draft",
    path: ["draftText"],
  })
  .refine(
    (suggestion) =>
      (suggestion.decision !== "pending") === (suggestion.decidedByStaffProfileId !== null),
    { message: "A staff decision maker is set iff decided", path: ["decidedByStaffProfileId"] },
  )
  .refine((suggestion) => (suggestion.decision !== "pending") === (suggestion.decidedAt !== null), {
    message: "decidedAt is required iff decided",
    path: ["decidedAt"],
  })
  .refine(
    (suggestion) =>
      suggestion.decidedAt === null || atOrAfter(suggestion.decidedAt, suggestion.createdAt),
    { message: "decidedAt is before createdAt", path: ["decidedAt"] },
  );
export type ServiceDeskAiSuggestion = z.infer<typeof ServiceDeskAiSuggestionSchema>;
