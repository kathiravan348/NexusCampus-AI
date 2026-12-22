import {
  EdgeEnrolmentSchema,
  EdgeHealthSchema,
  EdgeNodeSchema,
  EdgeSyncConflictSchema,
  PAGE_SIZE_MAX,
  pageSchema,
  type EdgeEnrolment,
  type EdgeHealth,
  type EdgeNode,
  type EdgeSyncConflict,
} from "@nexus/contracts";
import { queryKeys } from "../keys";
import { NO_PERSIST, useScopedQuery } from "../query";

/** M79 Edge node console (NEX-672): admin data, never kept on the device. */
const all = { pageSize: PAGE_SIZE_MAX };
const NodePage = pageSchema(EdgeNodeSchema);
const HealthPage = pageSchema(EdgeHealthSchema);
const EnrolmentPage = pageSchema(EdgeEnrolmentSchema);
const ConflictPage = pageSchema(EdgeSyncConflictSchema);

export function useEdgeNodes(filters: { readonly status?: EdgeNode["status"] } = {}) {
  return useScopedQuery(
    (s) => queryKeys.m79.nodes(s, filters),
    (c, signal) => c.get("/edge-nodes", NodePage, { ...all, ...filters }, { signal }),
    true,
    NO_PERSIST,
  );
}

export function useEdgeNodeHealth(
  filters: { readonly nodeId?: string; readonly syncState?: EdgeHealth["syncState"] } = {},
) {
  return useScopedQuery(
    (s) => queryKeys.m79.health(s, filters),
    (c, signal) => c.get("/edge-node-health", HealthPage, { ...all, ...filters }, { signal }),
    true,
    NO_PERSIST,
  );
}

export function useEdgeEnrolments(
  filters: { readonly nodeId?: string; readonly status?: EdgeEnrolment["status"] } = {},
) {
  return useScopedQuery(
    (s) => queryKeys.m79.enrolments(s, filters),
    (c, signal) => c.get("/edge-enrolments", EnrolmentPage, { ...all, ...filters }, { signal }),
    true,
    NO_PERSIST,
  );
}

export function useEdgeSyncConflicts(
  filters: { readonly nodeId?: string; readonly status?: EdgeSyncConflict["status"] } = {},
) {
  return useScopedQuery(
    (s) => queryKeys.m79.conflicts(s, filters),
    (c, signal) => c.get("/edge-sync-conflicts", ConflictPage, { ...all, ...filters }, { signal }),
    true,
    NO_PERSIST,
  );
}
