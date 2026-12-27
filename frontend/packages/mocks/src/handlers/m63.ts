import {
  ServiceCatalogueItemSchema,
  ServiceDeskAiSuggestionSchema,
  ServiceRequestEventSchema,
  ServiceRequestSchema,
  pageSchema,
  type ServiceRequest,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, type Viewer } from "../context";
import { mockDb } from "../db";
import { found, get, list, ok, param, sorted, newest, ranked } from "./route";

const READ = { module: "M63", permission: "m63.ticket.read" } as const;
const MANAGE = { module: "M63", permission: "m63.ticket.manage" } as const;

function canManage(viewer: Viewer): boolean {
  return viewer.permissions.has("m63.ticket.manage");
}

/**
 * Requests the viewer may see (D157):
 * - A grievance naming the viewer is always hidden (managers included).
 * - Without `m63.ticket.manage`, only requests raised by the viewer (never anonymous grievances).
 */
export function visibleRequests(viewer: Viewer): ServiceRequest[] {
  const manage = canManage(viewer);
  return ofTenant(mockDb.serviceRequests, viewer.tenantId).filter((row) => {
    if (row.kind === "grievance" && row.namedPersonIds.includes(viewer.personId)) {
      return false;
    }
    if (manage) return true;
    return !row.anonymous && row.raisedByPersonId === viewer.personId;
  });
}

function visibleRequestFilter(visible: readonly ServiceRequest[], url: URL): string | null {
  const serviceRequestId = param(url, "serviceRequestId");
  if (serviceRequestId !== null && !visible.some((row) => row.id === serviceRequestId)) {
    throw new ApiFailure("not_found");
  }
  return serviceRequestId;
}

export const m63Handlers = [
  get("/service-catalogue-items", READ, (ctx) =>
    list(
      ctx,
      ofTenant(mockDb.serviceCatalogueItems, ctx.viewer.tenantId),
      pageSchema(ServiceCatalogueItemSchema),
    ),
  ),
  get("/service-requests", READ, (ctx) =>
    list(
      ctx,
      sorted(
        visibleRequests(ctx.viewer),
        ranked((row) => row.status, ["open", "in_progress", "waiting"]),
        newest((row) => row.createdAt),
      ),
      pageSchema(ServiceRequestSchema),
    ),
  ),
  get("/service-requests/:id", READ, (ctx) => {
    const row = found(visibleRequests(ctx.viewer).find((item) => item.id === ctx.params["id"]));
    return ok(ServiceRequestSchema, row);
  }),
  get("/service-request-events", READ, (ctx) => {
    const visible = visibleRequests(ctx.viewer);
    const serviceRequestId = visibleRequestFilter(visible, ctx.url);
    const visibleIds = new Set(visible.map((row) => row.id));
    const manage = canManage(ctx.viewer);
    const rows = ofTenant(mockDb.serviceRequestEvents, ctx.viewer.tenantId).filter(
      (row) =>
        visibleIds.has(row.serviceRequestId) &&
        (serviceRequestId === null || row.serviceRequestId === serviceRequestId) &&
        (manage || row.visibility === "requester"),
    );
    return list(ctx, rows, pageSchema(ServiceRequestEventSchema));
  }),
  get("/service-desk-ai-suggestions", MANAGE, (ctx) => {
    const visible = visibleRequests(ctx.viewer);
    const serviceRequestId = visibleRequestFilter(visible, ctx.url);
    const nonGrievanceIds = new Set(
      visible.filter((row) => row.kind !== "grievance").map((row) => row.id),
    );
    const rows = ofTenant(mockDb.serviceDeskAiSuggestions, ctx.viewer.tenantId).filter(
      (row) =>
        nonGrievanceIds.has(row.serviceRequestId) &&
        (serviceRequestId === null || row.serviceRequestId === serviceRequestId),
    );
    return list(ctx, rows, pageSchema(ServiceDeskAiSuggestionSchema));
  }),
];
