import {
  BoardingScanSchema,
  DelayAlertSchema,
  DriverAssignmentSchema,
  IdSchema,
  IsoDateSchema,
  RouteDirectionSchema,
  RouteSuggestionDecisionSchema,
  RouteSuggestionKindSchema,
  RouteSuggestionSchema,
  StopAssignmentSchema,
  type StopAssignment,
  TransportRouteSchema,
  TransportTripSchema,
  TransportTripStatusSchema,
  VehiclePositionSchema,
  VehicleSchema,
  pageSchema,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";
import { ownBuses } from "./bus-map";
import { ownLearnerIds } from "./m37";
import { campusesWithin } from "./m61Places";
import { visible } from "./position-sources";
import { found, get, list } from "./route";

const READ = { module: "M52", permission: "m52.transport.read" } as const;
const MANAGE = { module: "M52", permission: "m52.transport.manage" } as const;

const canManage = (viewer: Viewer) => viewer.permissions.has(MANAGE.permission);

/** Routes of the campuses where the viewer is office or crew, as the backend's `routes_at` (NEX-882). */
function staffRoutes(viewer: Viewer, ...rights: string[]): ReadonlySet<string> {
  const campuses = new Set(rights.flatMap((right) => [...campusesWithin(viewer, right)]));
  return new Set(
    ofTenant(mockDb.transportRoutes, viewer.tenantId)
      .filter((row) => campuses.has(row.campusId))
      .map((row) => row.id),
  );
}

function crewTrips(viewer: Viewer): ReadonlySet<string> {
  const routes = staffRoutes(viewer, MANAGE.permission, "m52.boarding.record");
  return new Set(
    ofTenant(mockDb.transportTrips, viewer.tenantId)
      .filter((row) => routes.has(row.routeId))
      .map((row) => row.id),
  );
}

function ownRouteIds(viewer: Viewer): Set<string> {
  const learners = ownLearnerIds(viewer);
  const today = tenantDate(viewer.tenantId);
  return new Set(
    ofTenant(mockDb.stopAssignments, viewer.tenantId)
      .filter(
        (row) =>
          learners.has(row.learnerId) &&
          row.validFrom <= today &&
          (row.validTo === null || today <= row.validTo),
      )
      .map((row) => row.routeId),
  );
}

function scopedTrips(viewer: Viewer) {
  const trips = ofTenant(mockDb.transportTrips, viewer.tenantId);
  const routes = ownRouteIds(viewer);
  const crew = crewTrips(viewer);
  return trips.filter((trip) => crew.has(trip.id) || routes.has(trip.routeId));
}

function scopedLearnerRows<T extends { tenantId: string; learnerId: string }>(
  rows: readonly T[],
  viewer: Viewer,
  asStaff: (row: T) => boolean,
): T[] {
  const learners = ownLearnerIds(viewer);
  return ofTenant(rows, viewer.tenantId).filter(
    (row) => asStaff(row) || learners.has(row.learnerId),
  );
}

function invalidFilter(path: string): never {
  throw new ApiFailure("invalid_request", [{ path, message: "Invalid filter value" }]);
}

function filterValue<T>(
  url: URL,
  key: string,
  schema: { safeParse(value: unknown): { success: true; data: T } | { success: false } },
): T | null {
  const value = url.searchParams.get(key)?.trim() ?? null;
  if (value === null) return null;
  const parsed = schema.safeParse(value);
  if (!parsed.success) invalidFilter(key);
  return parsed.data;
}

function activeFilter(url: URL): boolean | null {
  const value = url.searchParams.get("active")?.trim() ?? null;
  if (value === null) return null;
  if (value !== "true" && value !== "false") invalidFilter("active");
  return value === "true";
}

const newestFirst =
  <T>(time: (row: T) => string) =>
  (a: T, b: T) =>
    Date.parse(time(b)) - Date.parse(time(a));

export const m52Handlers = [
  get("/transport-routes", READ, (ctx) => {
    const campusId = filterValue(ctx.url, "campusId", IdSchema);
    const direction = filterValue(ctx.url, "direction", RouteDirectionSchema);
    const active = activeFilter(ctx.url);
    const manage = canManage(ctx.viewer);
    const rows = ofTenant(mockDb.transportRoutes, ctx.viewer.tenantId)
      .filter(
        (row) =>
          (manage || row.active) &&
          (campusId === null || row.campusId === campusId) &&
          (direction === null || row.direction === direction) &&
          (active === null || row.active === active),
      )
      .sort((a, b) => a.code.localeCompare(b.code));
    return list(ctx, rows, pageSchema(TransportRouteSchema));
  }),
  get("/vehicles", READ, (ctx) => {
    const active = activeFilter(ctx.url);
    const manage = canManage(ctx.viewer);
    const rows = ofTenant(mockDb.vehicles, ctx.viewer.tenantId)
      .filter((row) => (manage || row.active) && (active === null || row.active === active))
      .sort((a, b) => a.plate.localeCompare(b.plate));
    return list(ctx, rows, pageSchema(VehicleSchema));
  }),
  get("/transport-trips", READ, (ctx) => {
    const routeId = filterValue(ctx.url, "routeId", IdSchema);
    const status = filterValue(ctx.url, "status", TransportTripStatusSchema);
    const date = filterValue(ctx.url, "date", IsoDateSchema);
    const rows = ofTenant(mockDb.transportTrips, ctx.viewer.tenantId)
      .filter(
        (row) =>
          (routeId === null || row.routeId === routeId) &&
          (status === null || row.status === status) &&
          (date === null || row.date === date),
      )
      .sort((a, b) => b.date.localeCompare(a.date));
    return list(ctx, rows, pageSchema(TransportTripSchema));
  }),
  get("/transport-trips/:id/positions", READ, (ctx) => {
    const trip = found(scopedTrips(ctx.viewer).find((row) => row.id === ctx.params["id"]));
    // Families see their own child's bus, and only while its trip runs (M52-003).
    if (!crewTrips(ctx.viewer).has(trip.id) && !ownBuses(ctx.viewer).has(trip.id))
      throw new ApiFailure("not_found");
    const rows = mockDb.vehiclePositions
      .filter((row) => row.tripId === trip.id && visible(row))
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    return list(ctx, rows, pageSchema(VehiclePositionSchema));
  }),
  get("/stop-assignments", READ, (ctx) => {
    const learnerId = filterValue(ctx.url, "learnerId", IdSchema);
    const routeId = filterValue(ctx.url, "routeId", IdSchema);
    const routes = staffRoutes(ctx.viewer, MANAGE.permission, "m52.boarding.record");
    const rows = scopedLearnerRows(mockDb.stopAssignments, ctx.viewer, (row) =>
      routes.has(row.routeId),
    ).filter(
      (row) =>
        (learnerId === null || row.learnerId === learnerId) &&
        (routeId === null || row.routeId === routeId),
    );
    // Those who ride today come before those who left.
    const last = (row: StopAssignment) => row.validTo ?? "9999";
    rows.sort((a, b) => last(b).localeCompare(last(a)) || (a.id < b.id ? -1 : 1));
    return list(ctx, rows, pageSchema(StopAssignmentSchema));
  }),
  get("/boarding-scans", READ, (ctx) => {
    const tripId = filterValue(ctx.url, "tripId", IdSchema);
    const learnerId = filterValue(ctx.url, "learnerId", IdSchema);
    const trips = crewTrips(ctx.viewer);
    const rows = scopedLearnerRows(mockDb.boardingScans, ctx.viewer, (row) => trips.has(row.tripId))
      .filter(
        (row) =>
          (tripId === null || row.tripId === tripId) &&
          (learnerId === null || row.learnerId === learnerId),
      )
      .sort(newestFirst((row) => row.at));
    return list(ctx, rows, pageSchema(BoardingScanSchema));
  }),
  get("/delay-alerts", READ, (ctx) => {
    const tripId = filterValue(ctx.url, "tripId", IdSchema);
    const viewer = ctx.viewer;
    const trips = new Set(scopedTrips(viewer).map((trip) => trip.id));
    const rows = ofTenant(mockDb.delayAlerts, viewer.tenantId)
      .filter((row) => trips.has(row.tripId) && (tripId === null || row.tripId === tripId))
      .sort(newestFirst((row) => row.sentAt));
    return list(ctx, rows, pageSchema(DelayAlertSchema));
  }),
  get("/driver-assignments", MANAGE, (ctx) => {
    const vehicleId = filterValue(ctx.url, "vehicleId", IdSchema);
    const rows = ofTenant(mockDb.driverAssignments, ctx.viewer.tenantId).filter(
      (row) => vehicleId === null || row.vehicleId === vehicleId,
    );
    return list(ctx, rows, pageSchema(DriverAssignmentSchema));
  }),
  get("/route-suggestions", MANAGE, (ctx) => {
    const kind = filterValue(ctx.url, "kind", RouteSuggestionKindSchema);
    const decision = filterValue(ctx.url, "decision", RouteSuggestionDecisionSchema);
    const routes = staffRoutes(ctx.viewer, MANAGE.permission);
    const rows = ofTenant(mockDb.routeSuggestions, ctx.viewer.tenantId)
      .filter(
        (row) =>
          routes.has(row.routeId) &&
          (kind === null || row.kind === kind) &&
          (decision === null || row.decision === decision),
      )
      .sort(newestFirst((row) => row.createdAt));
    return list(ctx, rows, pageSchema(RouteSuggestionSchema));
  }),
];
