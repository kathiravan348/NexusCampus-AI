import { describe, expect, it } from "vitest";
import {
  ApiClientSchema,
  ApiClientSecretIssuedSchema,
  IntegrationConnectionSchema,
  MappingSetSchema,
  MappingSuggestionSchema,
  SyncJobSchema,
  WebhookDeliverySchema,
  WebhookSubscriptionSchema,
} from "./integrations";

const createdAt = "2026-12-01T09:00:00Z";
const later = "2026-12-01T10:00:00Z";
const earlier = "2026-12-01T08:00:00Z";
const tenantId = "tenant-1";
const connectionId = "connection-1";
const clientId = "nxc_abcdefghijklmnop";
const client = {
  id: "client-1",
  tenantId,
  name: "Roster client",
  clientId,
  scopes: ["m14.learner.read", "m17.roll.read"],
  status: "active",
  rateLimitPerMinute: 60,
  secretLast4: "aB12",
  secretRotatedAt: createdAt,
  createdByStaffProfileId: "staff-1",
  createdAt,
  revokedAt: null,
};
const issued = { clientId, secret: "x".repeat(32), issuedAt: createdAt };
const webhook = {
  id: "subscription-1",
  tenantId,
  url: "https://example.test/events",
  eventTypes: ["m02.user.invited", "m17.roll.marked"],
  status: "active",
  signingSecretLast4: "aB12",
  signingAlgorithm: "hmac-sha256",
  maxAttempts: 3,
  createdAt,
  disabledReason: null,
};
const delivery = {
  id: "delivery-1",
  subscriptionId: webhook.id,
  eventId: "event-1",
  eventType: webhook.eventTypes[0],
  attempt: 1,
  status: "delivered",
  responseStatus: 200,
  nextAttemptAt: null,
  createdAt,
  deliveredAt: later,
};
const connection = {
  id: connectionId,
  tenantId,
  kind: "oneroster",
  providerKey: "demo_roster",
  name: "Roster sync",
  externalTenantId: "external-1",
  status: "connected",
  lastErrorCode: null,
  connectedAt: later,
  createdAt,
};
const counts = { read: 12, created: 4, updated: 5, skipped: 3, failed: 0 };
const job = {
  id: "job-1",
  connectionId,
  direction: "import",
  entity: "class",
  status: "succeeded",
  startedAt: createdAt,
  finishedAt: later,
  counts,
  errorCode: null,
};
const queued = {
  ...job,
  status: "queued",
  startedAt: null,
  finishedAt: null,
  counts: { read: 0, created: 0, updated: 0, skipped: 0, failed: 0 },
};
const mapping = {
  id: "mapping-1",
  connectionId,
  standard: "oneroster_1_2",
  entity: "person",
  externalField: "givenName",
  nexusField: "name.first",
  transform: "trim",
  required: true,
  updatedAt: later,
};
const mappings = [
  mapping,
  { ...mapping, id: "mapping-2", externalField: "familyName", nexusField: "name.last" },
  { ...mapping, id: "mapping-3", entity: "class", nexusField: "title" },
];
const suggestion = {
  id: "suggestion-1",
  tenantId,
  connectionId,
  entity: mapping.entity,
  externalField: mapping.externalField,
  nexusField: mapping.nexusField,
  transform: mapping.transform,
  confidence: 0.9,
  reasons: ["Matching field names"],
  decision: "pending",
  decidedByStaffProfileId: null,
  decidedAt: null,
  createdAt,
};

describe("API clients", () => {
  it.each([client, { ...client, status: "revoked", revokedAt: later }])(
    "accepts clients",
    (value) => {
      expect(ApiClientSchema.parse(value)).toEqual(value);
    },
  );
  it.each([
    { secret: issued.secret },
    { secretHash: "hash" },
    { scopes: [client.scopes[0], client.scopes[0]] },
    { scopes: [] },
    { scopes: ["*"] },
    { status: "revoked" },
    { revokedAt: later },
    { status: "revoked", revokedAt: earlier },
  ])("rejects invalid clients (%j)", (changes) => {
    expect(ApiClientSchema.safeParse({ ...client, ...changes }).success).toBe(false);
  });
  it("accepts only the one-time response shape", () => {
    expect(ApiClientSecretIssuedSchema.parse(issued)).toEqual(issued);
    expect(ApiClientSecretIssuedSchema.safeParse({ ...issued, extra: true }).success).toBe(false);
    expect(ApiClientSecretIssuedSchema.safeParse({ ...issued, secret: "short" }).success).toBe(
      false,
    );
  });
});

describe("Webhook subscriptions", () => {
  it.each([webhook, { ...webhook, status: "disabled", disabledReason: "Stopped" }])(
    "accepts subscriptions",
    (value) => expect(WebhookSubscriptionSchema.parse(value)).toEqual(value),
  );
  it.each([
    { url: "http://example.test/events" },
    { url: "https://user:pass@example.test/events" },
    { url: "invalid" },
    { eventTypes: ["invalid"] },
    { eventTypes: [webhook.eventTypes[0], webhook.eventTypes[0]] },
    { status: "disabled" },
    { disabledReason: "Stopped" },
    { signingSecret: "hidden" },
  ])("rejects invalid subscriptions (%j)", (changes) => {
    expect(WebhookSubscriptionSchema.safeParse({ ...webhook, ...changes }).success).toBe(false);
  });
});

describe("Webhook deliveries", () => {
  it.each([
    delivery,
    {
      ...delivery,
      status: "pending",
      responseStatus: null,
      deliveredAt: null,
      nextAttemptAt: later,
    },
    {
      ...delivery,
      status: "failed",
      responseStatus: 503,
      deliveredAt: null,
      nextAttemptAt: later,
    },
    { ...delivery, status: "abandoned", responseStatus: null, deliveredAt: null },
  ])("accepts delivery states", (value) => {
    expect(WebhookDeliverySchema.parse(value)).toEqual(value);
  });
  it.each([
    { payload: {} },
    { responseBody: "body" },
    { deliveredAt: null },
    { deliveredAt: earlier },
    { responseStatus: null },
    { nextAttemptAt: later },
    { status: "pending", deliveredAt: null, responseStatus: null },
  ])("rejects invalid deliveries (%j)", (changes) => {
    expect(WebhookDeliverySchema.safeParse({ ...delivery, ...changes }).success).toBe(false);
  });
});

describe("Integration connections", () => {
  it.each([
    connection,
    { ...connection, status: "error", lastErrorCode: "sync_failed" },
    { ...connection, status: "draft", connectedAt: null },
  ])("accepts connection states", (value) => {
    expect(IntegrationConnectionSchema.parse(value)).toEqual(value);
  });
  it.each([
    { status: "error" },
    { lastErrorCode: "sync_failed" },
    { connectedAt: null },
    { status: "disconnected" },
    { providerKey: "Bad" },
    { credentials: {} },
  ])("rejects invalid connections (%j)", (changes) => {
    expect(IntegrationConnectionSchema.safeParse({ ...connection, ...changes }).success).toBe(
      false,
    );
  });
});

describe("Sync jobs", () => {
  it.each([
    job,
    queued,
    { ...job, status: "running", finishedAt: null },
    { ...job, status: "failed", errorCode: "sync_failed" },
    { ...job, status: "cancelled" },
  ])("accepts job states", (value) => {
    expect(SyncJobSchema.parse(value)).toEqual(value);
  });
  it.each([
    { ...queued, startedAt: createdAt },
    { ...queued, counts },
    { ...job, finishedAt: earlier },
    { ...job, finishedAt: null },
    { ...job, status: "failed" },
    { ...job, counts: { ...counts, extra: 1 } },
    { ...job, rows: [] },
  ])("rejects invalid jobs (%j)", (value) => {
    expect(SyncJobSchema.safeParse(value).success).toBe(false);
  });
});

describe("Field mapping sets", () => {
  it("accepts three mappings including repeated fields across entities", () => {
    expect(MappingSetSchema.parse({ connectionId, mappings })).toEqual({ connectionId, mappings });
  });
  it.each([
    { values: [{ ...mappings[1], nexusField: mapping.nexusField }, mapping] },
    { values: [{ ...mappings[1], externalField: mapping.externalField }, mapping] },
    { values: [{ ...mapping, nexusField: "invalid.field-name" }] },
    { values: [{ ...mapping, extra: true }] },
    { values: [] },
  ])("rejects invalid mapping sets", ({ values }) => {
    expect(MappingSetSchema.safeParse({ connectionId, mappings: values }).success).toBe(false);
  });
});

describe("Mapping suggestions", () => {
  const accepted = {
    ...suggestion,
    decision: "accepted",
    decidedByStaffProfileId: "staff-1",
    decidedAt: later,
  };
  it.each([suggestion, accepted, { ...accepted, decision: "dismissed" }])(
    "accepts pending and decided suggestions",
    (value) => expect(MappingSuggestionSchema.parse(value)).toEqual(value),
  );
  it.each([
    { confidence: 1.2 },
    { decision: "accepted", decidedByStaffProfileId: "staff-1" },
    { ...accepted, decidedAt: earlier },
    { ...accepted, decidedByStaffProfileId: null },
    { decidedAt: later },
    { reasons: [] },
    { recordValue: "sample" },
  ])("rejects invalid suggestions (%j)", (changes) => {
    expect(MappingSuggestionSchema.safeParse({ ...suggestion, ...changes }).success).toBe(false);
  });
});
