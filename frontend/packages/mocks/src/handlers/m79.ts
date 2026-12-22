import {
  EdgeEnrolmentSchema,
  EdgeHealthSchema,
  EdgeNodeSchema,
  EdgeSyncConflictSchema,
  pageSchema,
} from "@nexus/contracts";
import { ApiFailure, ofTenant } from "../context";
import { mockDb } from "../db";
import { get, list, param, type RouteContext } from "./route";

/**
 * M79 Edge node read handlers (NEX-672, D216 rule 8, D245). Health reports carry no tenant id, so they are always
 * limited through the tenant's own nodes. No answer holds a node key or a full enrolment code.
 */

const NODES = {
  module: "M79",
  permission: ["m79.edge.read", "m79.edge.manage", "m79.enrolment.decide", "m79.conflicts.resolve"],
} as const;
const HEALTH = { module: "M79", permission: ["m79.edge.read", "m79.edge.manage"] } as const;
const ENROL = { module: "M79", permission: ["m79.edge.manage", "m79.enrolment.decide"] } as const;
const CONFLICTS = { module: "M79", permission: "m79.conflicts.resolve" } as const;

function oneOf<T extends string>(url: URL, key: string, options: readonly T[]): T | null {
  const value = param(url, key);
  if (value === null) return null;
  const known = options.find((option) => option === value);
  if (known === undefined) {
    throw new ApiFailure("invalid_request", [{ path: key, message: "Unknown value" }]);
  }
  return known;
}

/** The node ids a request may read: the tenant's own, or the one named in the query (any other → 404). */
function nodeIds(ctx: RouteContext): ReadonlySet<string> {
  const own = new Set(ofTenant(mockDb.edgeNodes, ctx.viewer.tenantId).map((row) => row.id));
  const id = param(ctx.url, "nodeId");
  if (id === null) return own;
  if (!own.has(id)) throw new ApiFailure("not_found");
  return new Set([id]);
}

export const m79Handlers = [
  get("/edge-nodes", NODES, (ctx) => {
    const status = oneOf(ctx.url, "status", EdgeNodeSchema.shape.status.options);
    const rows = ofTenant(mockDb.edgeNodes, ctx.viewer.tenantId).filter(
      (row) => status === null || row.status === status,
    );
    return list(ctx, rows, pageSchema(EdgeNodeSchema));
  }),
  get("/edge-node-health", HEALTH, (ctx) => {
    const ids = nodeIds(ctx);
    const state = oneOf(ctx.url, "syncState", EdgeHealthSchema.shape.syncState.options);
    const rows = mockDb.edgeHealth.filter(
      (row) => ids.has(row.nodeId) && (state === null || row.syncState === state),
    );
    return list(ctx, rows, pageSchema(EdgeHealthSchema));
  }),
  get("/edge-enrolments", ENROL, (ctx) => {
    const ids = nodeIds(ctx);
    const status = oneOf(ctx.url, "status", EdgeEnrolmentSchema.shape.status.options);
    const rows = ofTenant(mockDb.edgeEnrolments, ctx.viewer.tenantId).filter(
      (row) => ids.has(row.nodeId) && (status === null || row.status === status),
    );
    return list(ctx, rows, pageSchema(EdgeEnrolmentSchema));
  }),
  get("/edge-sync-conflicts", CONFLICTS, (ctx) => {
    const ids = nodeIds(ctx);
    const status = oneOf(ctx.url, "status", EdgeSyncConflictSchema.shape.status.options);
    const rows = ofTenant(mockDb.edgeConflicts, ctx.viewer.tenantId).filter(
      (row) => ids.has(row.nodeId) && (status === null || row.status === status),
    );
    return list(ctx, rows, pageSchema(EdgeSyncConflictSchema));
  }),
];
