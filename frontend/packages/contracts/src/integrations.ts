import { z } from "zod";
import { IdSchema, NameSchema, UtcDateTimeSchema } from "./common";
import { PermissionCodeSchema } from "./rbac";

const at = (value: string) => Date.parse(value);
const trimmed = (max: number) => z.string().trim().min(1).max(max);
const unique = (values: readonly unknown[]) => new Set(values).size === values.length;
const issue = (ctx: z.RefinementCtx, path: string, message: string) =>
  ctx.addIssue({ code: "custom", path: [path], message });
const ClientIdSchema = z.string().regex(/^nxc_[a-z0-9]{16,40}$/);
const Last4Schema = z.string().regex(/^[A-Za-z0-9]{4}$/);
const EventTypeSchema = z.string().regex(/^[mp]\d{2}(\.[a-z][a-zA-Z0-9]*){2,}$/);
const ErrorCodeSchema = z.string().regex(/^[a-z][a-z0-9_]{2,63}$/);
const NexusFieldSchema = z.string().regex(/^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*){0,3}$/);

/** Deny by default: clients have only the permission codes explicitly listed. */
export const ApiScopeSchema = PermissionCodeSchema;
export type ApiScope = z.infer<typeof ApiScopeSchema>;

/** The secret lives only in OpenBao. Read contracts carry no secret, hash or OpenBao path. */
export const ApiClientSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    name: NameSchema,
    clientId: ClientIdSchema,
    scopes: z.array(ApiScopeSchema).min(1).max(50),
    status: z.enum(["active", "suspended", "revoked"]),
    rateLimitPerMinute: z.int().min(10).max(6000),
    secretLast4: Last4Schema,
    secretRotatedAt: UtcDateTimeSchema,
    createdByStaffProfileId: IdSchema,
    createdAt: UtcDateTimeSchema,
    revokedAt: UtcDateTimeSchema.nullable(),
  })
  .superRefine((client, ctx) => {
    if (!unique(client.scopes)) issue(ctx, "scopes", "Scopes must be unique");
    if ((client.status === "revoked") !== (client.revokedAt !== null)) {
      issue(ctx, "revokedAt", "revokedAt is set iff revoked");
    }
    if (client.revokedAt !== null && at(client.revokedAt) < at(client.createdAt)) {
      issue(ctx, "revokedAt", "revokedAt is before createdAt");
    }
  });
export type ApiClient = z.infer<typeof ApiClientSchema>;

/** One-time create/rotate response only. Never persisted by the client app or returned by lists/reads. */
export const ApiClientSecretIssuedSchema = z.strictObject({
  clientId: ClientIdSchema,
  secret: z.string().min(32).max(128),
  issuedAt: UtcDateTimeSchema,
});
export type ApiClientSecretIssued = z.infer<typeof ApiClientSecretIssuedSchema>;

const webhookUrl = z
  .url()
  .max(2048)
  .refine((url) => URL.canParse(url) && new URL(url).protocol === "https:", "HTTPS required")
  .refine(
    (url) => !URL.canParse(url) || (!new URL(url).username && !new URL(url).password),
    "No credentials in the URL",
  );

export const WebhookSubscriptionSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    url: webhookUrl,
    eventTypes: z.array(EventTypeSchema).min(1).max(50),
    status: z.enum(["active", "paused", "disabled"]),
    signingSecretLast4: Last4Schema,
    signingAlgorithm: z.literal("hmac-sha256"),
    maxAttempts: z.int().min(1).max(10),
    createdAt: UtcDateTimeSchema,
    disabledReason: trimmed(300).nullable(),
  })
  .superRefine((subscription, ctx) => {
    if (!unique(subscription.eventTypes)) issue(ctx, "eventTypes", "Event types must be unique");
    if ((subscription.status === "disabled") !== (subscription.disabledReason !== null)) {
      issue(ctx, "disabledReason", "disabledReason is set iff disabled");
    }
  });
export type WebhookSubscription = z.infer<typeof WebhookSubscriptionSchema>;

/** Delivery metadata only. Event payloads belong in M02 audit; no headers or response bodies. */
export const WebhookDeliverySchema = z
  .strictObject({
    id: IdSchema,
    subscriptionId: IdSchema,
    eventId: IdSchema,
    eventType: EventTypeSchema,
    attempt: z.int().min(1),
    status: z.enum(["pending", "delivered", "failed", "abandoned"]),
    responseStatus: z.int().min(100).max(599).nullable(),
    nextAttemptAt: UtcDateTimeSchema.nullable(),
    createdAt: UtcDateTimeSchema,
    deliveredAt: UtcDateTimeSchema.nullable(),
  })
  .superRefine((delivery, ctx) => {
    const { status, responseStatus, nextAttemptAt, deliveredAt, createdAt } = delivery;
    if ((status === "delivered" || status === "failed") !== (responseStatus !== null)) {
      issue(ctx, "responseStatus", "responseStatus is set iff delivered or failed");
    }
    if ((status === "pending" || status === "failed") !== (nextAttemptAt !== null)) {
      issue(ctx, "nextAttemptAt", "nextAttemptAt is set iff pending or failed");
    }
    if ((status === "delivered") !== (deliveredAt !== null)) {
      issue(ctx, "deliveredAt", "deliveredAt is set iff delivered");
    }
    if (deliveredAt !== null && at(deliveredAt) < at(createdAt)) {
      issue(ctx, "deliveredAt", "deliveredAt is before createdAt");
    }
  });
export type WebhookDelivery = z.infer<typeof WebhookDeliverySchema>;

export const IntegrationKindSchema = z.enum([
  "lti",
  "oneroster",
  "google_workspace",
  "microsoft_365",
  "payment_gateway",
  "messaging_gateway",
  "government_portal",
  "other",
]);
export type IntegrationKind = z.infer<typeof IntegrationKindSchema>;

/** Provider-neutral: provider key and external ids only; credentials live in OpenBao (D140, D216). */
export const IntegrationConnectionSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    kind: IntegrationKindSchema,
    providerKey: z.string().regex(/^[a-z][a-z0-9_-]{1,31}$/),
    name: NameSchema,
    externalTenantId: trimmed(200).nullable(),
    status: z.enum(["draft", "connected", "error", "disconnected"]),
    lastErrorCode: ErrorCodeSchema.nullable(),
    connectedAt: UtcDateTimeSchema.nullable(),
    createdAt: UtcDateTimeSchema,
  })
  .superRefine((connection, ctx) => {
    if ((connection.status === "error") !== (connection.lastErrorCode !== null)) {
      issue(ctx, "lastErrorCode", "lastErrorCode is set iff error");
    }
    const connected = connection.status === "connected" || connection.status === "error";
    if (connected !== (connection.connectedAt !== null)) {
      issue(ctx, "connectedAt", "connectedAt is set iff connected or error");
    }
  });
export type IntegrationConnection = z.infer<typeof IntegrationConnectionSchema>;

export const SyncEntitySchema = z.enum([
  "person",
  "class",
  "enrolment",
  "grade",
  "calendar",
  "payment",
  "message",
]);
export type SyncEntity = z.infer<typeof SyncEntitySchema>;

export const SyncCountsSchema = z.strictObject({
  read: z.int().min(0),
  created: z.int().min(0),
  updated: z.int().min(0),
  skipped: z.int().min(0),
  failed: z.int().min(0),
});
export type SyncCounts = z.infer<typeof SyncCountsSchema>;

/** Sync metadata and counts only; no row data or names. */
export const SyncJobSchema = z
  .strictObject({
    id: IdSchema,
    connectionId: IdSchema,
    direction: z.enum(["import", "export"]),
    entity: SyncEntitySchema,
    status: z.enum(["queued", "running", "succeeded", "failed", "cancelled"]),
    startedAt: UtcDateTimeSchema.nullable(),
    finishedAt: UtcDateTimeSchema.nullable(),
    counts: SyncCountsSchema,
    errorCode: ErrorCodeSchema.nullable(),
  })
  .superRefine((job, ctx) => {
    const { status, startedAt, finishedAt, counts, errorCode } = job;
    if ((status === "queued") !== (startedAt === null)) {
      issue(ctx, "startedAt", "startedAt is null iff queued");
    }
    const terminal = status === "succeeded" || status === "failed" || status === "cancelled";
    if ((terminal && startedAt !== null) !== (finishedAt !== null)) {
      issue(ctx, "finishedAt", "finishedAt is set iff terminal and started");
    }
    if (finishedAt !== null && startedAt !== null && at(finishedAt) < at(startedAt)) {
      issue(ctx, "finishedAt", "finishedAt is before startedAt");
    }
    if (status === "queued" && Object.values(counts).some((count) => count !== 0)) {
      issue(ctx, "counts", "Queued jobs have zero counts");
    }
    if ((status === "failed") !== (errorCode !== null)) {
      issue(ctx, "errorCode", "errorCode is set iff failed");
    }
  });
export type SyncJob = z.infer<typeof SyncJobSchema>;

export const MappingTransformSchema = z.enum(["none", "lowercase", "trim", "date", "split_name"]);
export type MappingTransform = z.infer<typeof MappingTransformSchema>;

export const FieldMappingSchema = z.strictObject({
  id: IdSchema,
  connectionId: IdSchema,
  standard: z.enum(["lti_1_3", "oneroster_1_2"]),
  entity: SyncEntitySchema,
  externalField: trimmed(200),
  nexusField: NexusFieldSchema,
  transform: MappingTransformSchema,
  required: z.boolean(),
  updatedAt: UtcDateTimeSchema,
});
export type FieldMapping = z.infer<typeof FieldMappingSchema>;

export const MappingSetSchema = z
  .strictObject({
    connectionId: IdSchema,
    mappings: z.array(FieldMappingSchema).min(1).max(200),
  })
  .superRefine((set, ctx) => {
    if (!unique(set.mappings.map((mapping) => `${mapping.entity}:${mapping.externalField}`))) {
      issue(ctx, "mappings", "External fields must be unique per entity");
    }
    if (!unique(set.mappings.map((mapping) => `${mapping.entity}:${mapping.nexusField}`))) {
      issue(ctx, "mappings", "Nexus fields must be unique per entity");
    }
  });
export type MappingSet = z.infer<typeof MappingSetSchema>;

export const MappingDecisionSchema = z.enum(["pending", "accepted", "dismissed"]);
export type MappingDecision = z.infer<typeof MappingDecisionSchema>;

/**
 * AI uses field names and sample shapes only, never record values. A person decides;
 * accepting a suggestion creates no mapping by itself (D216 rule 2).
 */
export const MappingSuggestionSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    connectionId: IdSchema,
    entity: SyncEntitySchema,
    externalField: trimmed(200),
    nexusField: NexusFieldSchema,
    transform: MappingTransformSchema,
    confidence: z.number().min(0).max(1),
    reasons: z.array(trimmed(300)).min(1).max(5),
    decision: MappingDecisionSchema,
    decidedByStaffProfileId: IdSchema.nullable(),
    decidedAt: UtcDateTimeSchema.nullable(),
    createdAt: UtcDateTimeSchema,
  })
  .superRefine((suggestion, ctx) => {
    const decided = suggestion.decision !== "pending";
    if (
      decided !== (suggestion.decidedByStaffProfileId !== null) ||
      decided !== (suggestion.decidedAt !== null)
    ) {
      issue(ctx, "decidedAt", "Decider and decidedAt are set iff decided");
    }
    if (suggestion.decidedAt !== null && at(suggestion.decidedAt) < at(suggestion.createdAt)) {
      issue(ctx, "decidedAt", "decidedAt is before createdAt");
    }
  });
export type MappingSuggestion = z.infer<typeof MappingSuggestionSchema>;

/** Input to make an API client. The server refuses a right that its maker may not hand on (D270). */
export const ApiClientInputSchema = z.strictObject({
  name: NameSchema,
  scopes: z.array(ApiScopeSchema).min(1).max(50).refine(unique, "Scopes must be unique"),
  rateLimitPerMinute: z.int().min(10).max(6000),
});
export type ApiClientInput = z.infer<typeof ApiClientInputSchema>;

export const ApiClientStatusInputSchema = z.strictObject({
  status: z.enum(["active", "suspended", "revoked"]),
});
export type ApiClientStatusInput = z.infer<typeof ApiClientStatusInputSchema>;

/** The events a webhook can ask for. They carry ids, never names or contact details. */
export const WEBHOOK_EVENT_TYPES = ["m02.user.invited", "m17.roll.marked"] as const;
export type WebhookEventType = (typeof WEBHOOK_EVENT_TYPES)[number];

const INTERNAL = /(^|\.)(localhost|local|internal|intranet|lan|home|corp|arpa)$/;

/** A public host by name on the usual port, so a webhook is no way into an internal network (D270). */
const isPublicHost = (value: string) => {
  if (!URL.canParse(value)) return false;
  const { hostname, port, hash } = new URL(value);
  const byName = hostname.includes(".") && !/^[\d.]+$/.test(hostname) && !hostname.startsWith("[");
  return (
    byName && !hostname.endsWith(".") && port === "" && hash === "" && !INTERNAL.test(hostname)
  );
};

export const WebhookInputSchema = z.strictObject({
  url: webhookUrl.refine(isPublicHost, "A public host is required"),
  eventTypes: z
    .array(z.enum(WEBHOOK_EVENT_TYPES))
    .min(1)
    .refine(unique, "Event types must be unique"),
});
export type WebhookInput = z.infer<typeof WebhookInputSchema>;

export const WebhookStatusInputSchema = z.strictObject({ status: z.enum(["active", "paused"]) });
export type WebhookStatusInput = z.infer<typeof WebhookStatusInputSchema>;

/** One-time create/rotate response only, like `ApiClientSecretIssuedSchema`. */
export const WebhookSecretIssuedSchema = z.strictObject({
  id: IdSchema,
  secret: z.string().min(32).max(128),
  issuedAt: UtcDateTimeSchema,
});
export type WebhookSecretIssued = z.infer<typeof WebhookSecretIssuedSchema>;

/** Adds an unfinished service; signing in to it belongs to its connector (D271). */
export const IntegrationConnectionInputSchema = z.strictObject({
  kind: IntegrationKindSchema,
  name: NameSchema,
});
export type IntegrationConnectionInput = z.infer<typeof IntegrationConnectionInputSchema>;

export const MappingDecisionInputSchema = z.strictObject({
  decision: MappingDecisionSchema.exclude(["pending"]),
});
export type MappingDecisionInput = z.infer<typeof MappingDecisionInputSchema>;
