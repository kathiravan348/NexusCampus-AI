import {
  ApiClientSchema,
  IntegrationConnectionSchema,
  IntegrationKindSchema,
  MappingDecisionSchema,
  MappingSetSchema,
  MappingSuggestionSchema,
  SyncJobSchema,
  WebhookDeliverySchema,
  WebhookSubscriptionSchema,
  pageSchema,
} from "@nexus/contracts";
import { ApiFailure, ofTenant } from "../context";
import { mockDb } from "../db";
import { get, list, param, type RouteContext } from "./route";

/**
 * M75 integrations hub read handlers (NEX-671, D216 rule 4, D241). No answer holds a secret. Deliveries, sync jobs and
 * mapping sets carry no tenant id, so they are always limited through the tenant's own subscriptions and connections.
 */

const READ = {
  module: "M75",
  permission: ["m75.integrations.read", "m75.integrations.manage"],
} as const;
const MANAGE = { module: "M75", permission: "m75.integrations.manage" } as const;
const CLIENTS = { module: "M75", permission: "m75.apiclients.manage" } as const;
const WEBHOOKS = { module: "M75", permission: "m75.webhooks.manage" } as const;

function oneOf<T extends string>(url: URL, key: string, options: readonly T[]): T | null {
  const value = param(url, key);
  if (value === null) return null;
  const known = options.find((option) => option === value);
  if (known === undefined) {
    throw new ApiFailure("invalid_request", [{ path: key, message: "Unknown value" }]);
  }
  return known;
}

/** The parent ids a request may read: the tenant's own, or the one named in the query (any other → 404). */
function parentIds(
  ctx: RouteContext,
  rows: readonly { readonly id: string; readonly tenantId: string }[],
  key: string,
): ReadonlySet<string> {
  const own = new Set(ofTenant(rows, ctx.viewer.tenantId).map((row) => row.id));
  const id = param(ctx.url, key);
  if (id === null) return own;
  if (!own.has(id)) throw new ApiFailure("not_found");
  return new Set([id]);
}

const connectionIds = (ctx: RouteContext) =>
  parentIds(ctx, mockDb.integrationConnections, "connectionId");

export const m75Handlers = [
  get("/integration-connections", READ, (ctx) => {
    const kind = oneOf(ctx.url, "kind", IntegrationKindSchema.options);
    const rows = ofTenant(mockDb.integrationConnections, ctx.viewer.tenantId).filter(
      (row) => kind === null || row.kind === kind,
    );
    return list(ctx, rows, pageSchema(IntegrationConnectionSchema));
  }),
  get("/integration-sync-jobs", READ, (ctx) => {
    const ids = connectionIds(ctx);
    const status = oneOf(ctx.url, "status", SyncJobSchema.shape.status.options);
    const rows = mockDb.syncJobs.filter(
      (row) => ids.has(row.connectionId) && (status === null || row.status === status),
    );
    return list(ctx, rows, pageSchema(SyncJobSchema));
  }),
  get("/integration-mapping-sets", READ, (ctx) => {
    const ids = connectionIds(ctx);
    const rows = mockDb.mappingSets.filter((row) => ids.has(row.connectionId));
    return list(ctx, rows, pageSchema(MappingSetSchema));
  }),
  get("/integration-mapping-suggestions", MANAGE, (ctx) => {
    const ids = connectionIds(ctx);
    const decision = oneOf(ctx.url, "decision", MappingDecisionSchema.options);
    const rows = ofTenant(mockDb.mappingSuggestions, ctx.viewer.tenantId).filter(
      (row) => ids.has(row.connectionId) && (decision === null || row.decision === decision),
    );
    return list(ctx, rows, pageSchema(MappingSuggestionSchema));
  }),
  get("/api-clients", CLIENTS, (ctx) => {
    const status = oneOf(ctx.url, "status", ApiClientSchema.shape.status.options);
    const rows = ofTenant(mockDb.apiClients, ctx.viewer.tenantId).filter(
      (row) => status === null || row.status === status,
    );
    return list(ctx, rows, pageSchema(ApiClientSchema));
  }),
  get("/webhook-subscriptions", WEBHOOKS, (ctx) => {
    const status = oneOf(ctx.url, "status", WebhookSubscriptionSchema.shape.status.options);
    const rows = ofTenant(mockDb.webhookSubscriptions, ctx.viewer.tenantId).filter(
      (row) => status === null || row.status === status,
    );
    return list(ctx, rows, pageSchema(WebhookSubscriptionSchema));
  }),
  get("/webhook-deliveries", WEBHOOKS, (ctx) => {
    const ids = parentIds(ctx, mockDb.webhookSubscriptions, "subscriptionId");
    const status = oneOf(ctx.url, "status", WebhookDeliverySchema.shape.status.options);
    const rows = mockDb.webhookDeliveries.filter(
      (row) => ids.has(row.subscriptionId) && (status === null || row.status === status),
    );
    return list(ctx, rows, pageSchema(WebhookDeliverySchema));
  }),
];
