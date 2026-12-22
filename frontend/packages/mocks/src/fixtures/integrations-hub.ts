import type {
  ApiClient,
  FieldMapping,
  IntegrationConnection,
  MappingSet,
  MappingSuggestion,
  SyncJob,
  WebhookDelivery,
  WebhookSubscription,
} from "../../../contracts/src/integrations";
import { TENANT } from "./ids";
import {
  HUB_API_CLIENT,
  HUB_CONNECTION,
  HUB_DELIVERY,
  HUB_EVENT,
  HUB_MAPPING,
  HUB_SUGGESTION,
  HUB_SYNC_JOB,
  HUB_WEBHOOK,
} from "./ids-stage7-integrations";
import { GATE_STAFF } from "./visitors-gate";

const { riverside: RV, littleSteps: LS, northbridge: NB } = TENANT;
const createdAt = "2026-12-18T09:00:00Z";
const updatedAt = "2026-12-19T09:00:00Z";
const startedAt = "2026-12-22T09:00:00Z";
const finishedAt = "2026-12-22T09:05:00Z";
const nextAttemptAt = "2026-12-22T09:15:00Z";
type ClientSeed = [
  key: keyof typeof HUB_API_CLIENT,
  tenantId: typeof RV | typeof LS | typeof NB,
  status: ApiClient["status"],
  rateLimitPerMinute: number,
  secretLast4: string,
  scopes: ApiClient["scopes"],
];
const institutionRead = "m01.institution.read";
const planRead = "m05.plan.read";
const clientSeeds: ClientSeed[] = [
  ["rvActive", RV, "active", 600, "aB3c", [institutionRead, "m02.user.read"]],
  ["rvSuspended", RV, "suspended", 120, "dE4f", [planRead]],
  ["rvRevoked", RV, "revoked", 60, "gH5i", [institutionRead]],
  ["ls", LS, "active", 120, "jK6l", [institutionRead]],
  ["nb", NB, "active", 240, "mN7o", [planRead]],
];
const staffByTenant = { [RV]: GATE_STAFF.rv, [LS]: GATE_STAFF.ls, [NB]: GATE_STAFF.nb };
export const HUB_API_CLIENTS: readonly ApiClient[] = clientSeeds.map(
  ([key, tenantId, status, rateLimitPerMinute, secretLast4, scopes]) => ({
    id: HUB_API_CLIENT[key],
    tenantId,
    name: `Demo ${status} reader`,
    status,
    rateLimitPerMinute,
    secretLast4,
    scopes,
    clientId: `nxc_democlient${HUB_API_CLIENT[key].replaceAll("-", "")}`,
    createdByStaffProfileId: staffByTenant[tenantId],
    createdAt,
    secretRotatedAt: createdAt,
    revokedAt: status === "revoked" ? updatedAt : null,
  }),
);

const webhookDefaults = {
  createdAt,
  signingAlgorithm: "hmac-sha256" as const,
  disabledReason: null,
};
export const HUB_WEBHOOKS: readonly WebhookSubscription[] = [
  {
    ...webhookDefaults,
    id: HUB_WEBHOOK.rvActive,
    tenantId: RV,
    url: "https://hooks.riverside.example/nexus",
    eventTypes: ["m02.user.invited", "m17.roll.marked"],
    status: "active",
    signingSecretLast4: "pQ8r",
    maxAttempts: 5,
  },
  {
    ...webhookDefaults,
    id: HUB_WEBHOOK.rvDisabled,
    tenantId: RV,
    url: "https://hooks.riverside.example/nexus",
    eventTypes: ["m02.user.invited"],
    status: "disabled",
    signingSecretLast4: "sT9u",
    maxAttempts: 3,
    disabledReason: "Retry limit reached",
  },
  {
    ...webhookDefaults,
    id: HUB_WEBHOOK.ls,
    tenantId: LS,
    url: "https://hooks.littlesteps.example/nexus",
    eventTypes: ["m17.roll.marked"],
    status: "paused",
    signingSecretLast4: "vW1x",
    maxAttempts: 8,
  },
];

function delivery(
  id: string,
  eventId: string,
  eventType: string,
  status: WebhookDelivery["status"],
  attempt: number,
): WebhookDelivery {
  return {
    id,
    subscriptionId: HUB_WEBHOOK.rvActive,
    eventId,
    eventType,
    attempt,
    status,
    createdAt: startedAt,
    responseStatus: status === "delivered" ? 200 : status === "failed" ? 503 : null,
    nextAttemptAt: status === "failed" || status === "pending" ? nextAttemptAt : null,
    deliveredAt: status === "delivered" ? finishedAt : null,
  };
}

export const HUB_DELIVERIES: readonly WebhookDelivery[] = [
  delivery(HUB_DELIVERY.delivered, HUB_EVENT.delivered, "m02.user.invited", "delivered", 1),
  delivery(HUB_DELIVERY.failed, HUB_EVENT.failed, "m17.roll.marked", "failed", 2),
  delivery(HUB_DELIVERY.pending, HUB_EVENT.pending, "m02.user.invited", "pending", 1),
  delivery(HUB_DELIVERY.abandoned, HUB_EVENT.abandoned, "m17.roll.marked", "abandoned", 5),
];

const connectionDefaults = {
  createdAt,
  externalTenantId: null,
  lastErrorCode: null,
  connectedAt: null,
};
export const HUB_CONNECTIONS: readonly IntegrationConnection[] = [
  {
    ...connectionDefaults,
    id: HUB_CONNECTION.rvRoster,
    tenantId: RV,
    kind: "oneroster",
    providerKey: "demo-sis",
    name: "Demo SIS",
    externalTenantId: "ext-rv-a",
    status: "connected",
    connectedAt: updatedAt,
  },
  {
    ...connectionDefaults,
    id: HUB_CONNECTION.rvLti,
    tenantId: RV,
    kind: "lti",
    providerKey: "demo-learning",
    name: "Demo Learning",
    status: "error",
    lastErrorCode: "token_expired",
    connectedAt: updatedAt,
  },
  {
    ...connectionDefaults,
    id: HUB_CONNECTION.ls,
    tenantId: LS,
    kind: "google_workspace",
    providerKey: "demo-workspace",
    name: "Demo Workspace",
    status: "draft",
  },
  {
    ...connectionDefaults,
    id: HUB_CONNECTION.nb,
    tenantId: NB,
    kind: "payment_gateway",
    providerKey: "demo-payments",
    name: "Demo Payments",
    status: "disconnected",
  },
];

function job(
  id: string,
  entity: SyncJob["entity"],
  status: SyncJob["status"],
  counts: SyncJob["counts"],
): SyncJob {
  return {
    id,
    connectionId: HUB_CONNECTION.rvRoster,
    entity,
    status,
    direction: entity === "grade" ? "export" : "import",
    startedAt: status === "queued" ? null : startedAt,
    finishedAt: status === "succeeded" || status === "failed" ? finishedAt : null,
    errorCode: status === "failed" ? "mapping_invalid" : null,
    counts,
  };
}

function counts(
  created: number,
  updated: number,
  skipped: number,
  failed: number,
): SyncJob["counts"] {
  return { read: created + updated + skipped + failed, created, updated, skipped, failed };
}

export const HUB_SYNC_JOBS: readonly SyncJob[] = [
  job(HUB_SYNC_JOB.succeeded, "person", "succeeded", counts(10, 25, 5, 0)),
  job(HUB_SYNC_JOB.failed, "enrolment", "failed", counts(0, 0, 0, 12)),
  job(HUB_SYNC_JOB.running, "grade", "running", counts(0, 8, 0, 0)),
  job(HUB_SYNC_JOB.queued, "class", "queued", counts(0, 0, 0, 0)),
];

function mapping(
  id: string,
  entity: FieldMapping["entity"],
  externalField: string,
  nexusField: string,
  transform: FieldMapping["transform"],
): FieldMapping {
  return {
    id,
    entity,
    externalField,
    nexusField,
    transform,
    connectionId: HUB_CONNECTION.rvRoster,
    standard: "oneroster_1_2",
    required: true,
    updatedAt,
  };
}

export const HUB_MAPPING_SETS: readonly MappingSet[] = [
  {
    connectionId: HUB_CONNECTION.rvRoster,
    mappings: [
      mapping(HUB_MAPPING.firstName, "person", "givenName", "person.firstName", "trim"),
      mapping(HUB_MAPPING.lastName, "person", "familyName", "person.lastName", "trim"),
      mapping(HUB_MAPPING.personId, "person", "sourcedId", "person.externalId", "none"),
      mapping(HUB_MAPPING.classId, "class", "sourcedId", "class.externalId", "none"),
      mapping(HUB_MAPPING.classTitle, "class", "title", "class.name", "trim"),
      mapping(HUB_MAPPING.enrolmentRole, "enrolment", "role", "enrolment.role", "lowercase"),
    ],
  },
];

const suggestionDefaults = {
  tenantId: RV,
  connectionId: HUB_CONNECTION.rvRoster,
  createdAt,
  transform: "trim" as const,
  decidedAt: updatedAt,
  decidedByStaffProfileId: GATE_STAFF.rv,
};
export const HUB_MAPPING_SUGGESTIONS: readonly MappingSuggestion[] = [
  {
    ...suggestionDefaults,
    id: HUB_SUGGESTION.pending,
    entity: "person",
    externalField: "middleName",
    nexusField: "person.middleName",
    confidence: 0.91,
    reasons: ["Matching field suffixes and string shapes"],
    decision: "pending",
    decidedAt: null,
    decidedByStaffProfileId: null,
  },
  {
    ...suggestionDefaults,
    id: HUB_SUGGESTION.accepted,
    entity: "class",
    externalField: "classCode",
    nexusField: "class.code",
    confidence: 0.96,
    reasons: ["Both field names denote a class code"],
    decision: "accepted",
  },
  {
    ...suggestionDefaults,
    id: HUB_SUGGESTION.dismissed,
    entity: "class",
    externalField: "classType",
    nexusField: "class.name",
    transform: "none",
    confidence: 0.42,
    reasons: ["Both fields have string shapes but different names"],
    decision: "dismissed",
  },
];
