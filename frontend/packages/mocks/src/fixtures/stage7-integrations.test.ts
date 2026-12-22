import {
  ApiClientSchema,
  FieldMappingSchema,
  IntegrationConnectionSchema,
  MappingSetSchema,
  MappingSuggestionSchema,
  SyncJobSchema,
  WebhookDeliverySchema,
  WebhookSubscriptionSchema,
} from "../../../contracts/src/integrations";
import { describe, expect, it } from "vitest";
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
import {
  HUB_API_CLIENTS,
  HUB_CONNECTIONS,
  HUB_DELIVERIES,
  HUB_MAPPING_SETS,
  HUB_MAPPING_SUGGESTIONS,
  HUB_SYNC_JOBS,
  HUB_WEBHOOKS,
} from "./integrations-hub";
import { PERMISSIONS } from "./rbac";
import { GATE_STAFF } from "./visitors-gate";

const sets = [
  [ApiClientSchema, HUB_API_CLIENTS, HUB_API_CLIENT],
  [WebhookSubscriptionSchema, HUB_WEBHOOKS, HUB_WEBHOOK],
  [WebhookDeliverySchema, HUB_DELIVERIES, HUB_DELIVERY],
  [IntegrationConnectionSchema, HUB_CONNECTIONS, HUB_CONNECTION],
  [SyncJobSchema, HUB_SYNC_JOBS, HUB_SYNC_JOB],
  [FieldMappingSchema, HUB_MAPPING_SETS.flatMap((set) => set.mappings), HUB_MAPPING],
  [MappingSuggestionSchema, HUB_MAPPING_SUGGESTIONS, HUB_SUGGESTION],
] as const;

describe("M75 integrations hub fixtures", () => {
  it("parses all rows and uses unique declared identifiers", () => {
    const ids: string[] = [];
    for (const [schema, rows, declared] of sets) {
      for (const row of rows) {
        expect(schema.safeParse(row).error, row.id).toBeUndefined();
        ids.push(row.id);
      }
      expect(rows.map((row) => row.id).sort()).toEqual(Object.values(declared).sort());
    }
    const events = HUB_DELIVERIES.map((row) => row.eventId);
    expect(events.sort()).toEqual(Object.values(HUB_EVENT).sort());
    ids.push(...events);
    expect(new Set(ids).size).toBe(ids.length);
    for (const set of HUB_MAPPING_SETS) {
      expect(MappingSetSchema.safeParse(set).error).toBeUndefined();
    }
  });

  it("uses existing tenants, tenant staff and explicit permission catalogue scopes", () => {
    const staff = new Map<string, string>([
      [TENANT.riverside, GATE_STAFF.rv],
      [TENANT.littleSteps, GATE_STAFF.ls],
      [TENANT.northbridge, GATE_STAFF.nb],
    ]);
    for (const row of [
      ...HUB_API_CLIENTS,
      ...HUB_WEBHOOKS,
      ...HUB_CONNECTIONS,
      ...HUB_MAPPING_SUGGESTIONS,
    ]) {
      expect(Object.values(TENANT)).toContain(row.tenantId);
    }
    for (const client of HUB_API_CLIENTS) {
      expect(client.createdByStaffProfileId).toBe(staff.get(client.tenantId));
      expect(client.scopes.length).toBeLessThanOrEqual(4);
      expect(client.rateLimitPerMinute).toBeGreaterThanOrEqual(60);
      expect(client.rateLimitPerMinute).toBeLessThanOrEqual(600);
      for (const scope of client.scopes) {
        expect(PERMISSIONS.find((permission) => permission.code === scope)?.sensitive).toBe(false);
        expect(scope).toMatch(/\.read$/);
      }
    }
    expect(new Set(HUB_API_CLIENTS.map((row) => row.clientId)).size).toBe(HUB_API_CLIENTS.length);
  });

  it("covers the required tenant and status combinations", () => {
    expect(HUB_API_CLIENTS.map(({ tenantId, status }) => [tenantId, status])).toEqual([
      [TENANT.riverside, "active"],
      [TENANT.riverside, "suspended"],
      [TENANT.riverside, "revoked"],
      [TENANT.littleSteps, "active"],
      [TENANT.northbridge, "active"],
    ]);
    expect(HUB_WEBHOOKS.map(({ tenantId, status }) => [tenantId, status])).toEqual([
      [TENANT.riverside, "active"],
      [TENANT.riverside, "disabled"],
      [TENANT.littleSteps, "paused"],
    ]);
    expect(HUB_DELIVERIES.map(({ status, responseStatus }) => [status, responseStatus])).toEqual([
      ["delivered", 200],
      ["failed", 503],
      ["pending", null],
      ["abandoned", null],
    ]);
    expect(HUB_CONNECTIONS.map(({ tenantId, kind, status }) => [tenantId, kind, status])).toEqual([
      [TENANT.riverside, "oneroster", "connected"],
      [TENANT.riverside, "lti", "error"],
      [TENANT.littleSteps, "google_workspace", "draft"],
      [TENANT.northbridge, "payment_gateway", "disconnected"],
    ]);
    expect(
      HUB_SYNC_JOBS.map(({ direction, entity, status }) => [direction, entity, status]),
    ).toEqual([
      ["import", "person", "succeeded"],
      ["import", "enrolment", "failed"],
      ["export", "grade", "running"],
      ["import", "class", "queued"],
    ]);
    expect(HUB_MAPPING_SETS).toHaveLength(1);
    expect(HUB_MAPPING_SETS[0]?.mappings).toHaveLength(6);
    expect(HUB_MAPPING_SUGGESTIONS.map((row) => row.decision)).toEqual([
      "pending",
      "accepted",
      "dismissed",
    ]);
  });

  it("links deliveries, jobs and mappings to the tenant subscription or connection", () => {
    for (const delivery of HUB_DELIVERIES) {
      const webhook = HUB_WEBHOOKS.find((row) => row.id === delivery.subscriptionId);
      expect(webhook?.id).toBe(HUB_WEBHOOK.rvActive);
      expect(webhook?.tenantId).toBe(TENANT.riverside);
      expect(webhook?.eventTypes).toContain(delivery.eventType);
      expect(delivery.attempt).toBeLessThanOrEqual(webhook?.maxAttempts ?? 0);
    }
    for (const row of [
      ...HUB_SYNC_JOBS,
      ...HUB_MAPPING_SETS,
      ...HUB_MAPPING_SETS.flatMap((set) => set.mappings),
      ...HUB_MAPPING_SUGGESTIONS,
    ]) {
      const connection = HUB_CONNECTIONS.find((item) => item.id === row.connectionId);
      expect(connection?.id).toBe(HUB_CONNECTION.rvRoster);
      expect(connection?.tenantId).toBe(TENANT.riverside);
      if ("tenantId" in row) expect(row.tenantId).toBe(connection?.tenantId);
    }
    for (const set of HUB_MAPPING_SETS) {
      expect(set.mappings.every((mapping) => mapping.connectionId === set.connectionId)).toBe(true);
    }
    for (const suggestion of HUB_MAPPING_SUGGESTIONS) {
      if (suggestion.decision !== "pending") {
        expect(suggestion.decidedByStaffProfileId).toBe(GATE_STAFF.rv);
      }
    }
  });

  it("keeps data neutral, metadata-only and free of sensitive values", () => {
    const serialized = JSON.stringify([...sets.map(([, rows]) => rows), HUB_MAPPING_SETS]);
    expect(serialized).not.toMatch(/"(?:secret|hash|token|password|openbao|vault)"\s*:/i);
    expect(serialized).not.toMatch(/(?:openbao|vault)[:/]/i);
    expect(serialized).not.toMatch(/health|medical|safeguard|allerg/i);
    expect(serialized).not.toMatch(/\d{8,}/);
    expect(serialized).not.toMatch(/\+\d[\d ()-]{5,}\d/);
    expect(serialized).not.toMatch(/"(?:\(\d{2,4}\)|\d{2,4})[ -]\d{3}[ -]\d{4}"/);
    expect(serialized).not.toMatch(/[^\s@"]+@[^\s@"]+\.[a-z]+/i);
    expect(serialized).not.toMatch(/http:\/\//i);
    for (const webhook of HUB_WEBHOOKS) {
      const url = new URL(webhook.url);
      expect(url.protocol).toBe("https:");
      expect(url.hostname).toMatch(/^hooks\.[a-z]+\.example$/);
      expect(url.username).toBe("");
      expect(url.password).toBe("");
    }
    for (const connection of HUB_CONNECTIONS) {
      expect(connection.providerKey).toMatch(/^demo-/);
      expect(connection.name).toMatch(/^Demo /);
    }
  });
});
