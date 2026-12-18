import {
  TransportRouteInputSchema,
  TransportRouteSchema,
  VehicleInputSchema,
  VehicleSchema,
  DriverAssignmentInputSchema,
  DriverAssignmentSchema,
  StopAssignmentInputSchema,
  StopAssignmentSchema,
  RouteSuggestionDecisionInputSchema,
  RouteSuggestionSchema,
} from "@nexus/contracts";
import { ApiFailure, tenantDate } from "../context";
import { mockDb } from "../db";
import { found } from "./route";
import {
  create,
  input,
  MANAGE,
  tenantRow,
  update,
  writeM52,
  type Context,
} from "./m52-trip-writes";
import { newId } from "./write";

function saveRoute(ctx: Context, editing: boolean) {
  const old = editing ? tenantRow(mockDb.transportRoutes, ctx.tenantId, ctx.id) : null;
  const body = input(TransportRouteInputSchema, ctx.raw);
  tenantRow(mockDb.campuses, ctx.tenantId, body.campusId);
  if (
    mockDb.transportRoutes.some(
      (row) => row.tenantId === ctx.tenantId && row.id !== old?.id && row.code === body.code,
    )
  )
    throw new ApiFailure("conflict");
  if (
    old &&
    mockDb.stopAssignments.some(
      (row) =>
        row.tenantId === ctx.tenantId &&
        row.routeId === old.id &&
        !body.stops.some((stop) => stop.id === row.stopId),
    )
  )
    throw new ApiFailure("conflict");
  const row = input(TransportRouteSchema, {
    ...body,
    tenantId: ctx.tenantId,
    id: old?.id ?? newId("route"),
  });
  return old
    ? update(mockDb.transportRoutes, old, row, "transportRoute", Object.keys(body))
    : create(mockDb.transportRoutes, row, "transportRoute");
}

function saveVehicle(ctx: Context, editing: boolean) {
  const old = editing ? tenantRow(mockDb.vehicles, ctx.tenantId, ctx.id) : null;
  const body = input(VehicleInputSchema, ctx.raw);
  if (
    mockDb.vehicles.some(
      (row) => row.tenantId === ctx.tenantId && row.id !== old?.id && row.plate === body.plate,
    )
  )
    throw new ApiFailure("conflict");
  const row = input(VehicleSchema, {
    ...body,
    tenantId: ctx.tenantId,
    id: old?.id ?? newId("vehicle"),
  });
  return old
    ? update(mockDb.vehicles, old, row, "vehicle", Object.keys(body))
    : create(mockDb.vehicles, row, "vehicle");
}

function addDriver(ctx: Context) {
  const body = input(DriverAssignmentInputSchema, ctx.raw);
  tenantRow(mockDb.vehicles, ctx.tenantId, body.vehicleId);
  const today = tenantDate(ctx.tenantId, new Date(ctx.now));
  for (const id of [body.driverStaffProfileId, body.attendantStaffProfileId]) {
    if (id === null) continue;
    const staff = tenantRow(mockDb.roleProfiles, ctx.tenantId, id);
    if (staff.kind !== "staff") throw new ApiFailure("not_found");
    if (
      staff.status !== "active" ||
      staff.effectiveFrom > today ||
      (staff.effectiveTo !== null && staff.effectiveTo < today)
    )
      throw new ApiFailure("conflict");
  }
  return create(
    mockDb.driverAssignments,
    input(DriverAssignmentSchema, {
      ...body,
      tenantId: ctx.tenantId,
      id: newId("driver-assignment"),
    }),
    "driverAssignment",
  );
}

function addStop(ctx: Context) {
  const body = input(StopAssignmentInputSchema, ctx.raw);
  tenantRow(mockDb.learners, ctx.tenantId, body.learnerId);
  const route = tenantRow(mockDb.transportRoutes, ctx.tenantId, body.routeId);
  found(route.stops.find((stop) => stop.id === body.stopId));
  if (
    !route.active ||
    mockDb.stopAssignments.some(
      (row) =>
        row.tenantId === ctx.tenantId &&
        row.learnerId === body.learnerId &&
        row.validTo === null &&
        (body.validTo === null || body.validTo >= row.validFrom),
    )
  )
    throw new ApiFailure("conflict");
  return create(
    mockDb.stopAssignments,
    input(StopAssignmentSchema, {
      ...body,
      tenantId: ctx.tenantId,
      id: newId("stop-assignment"),
      createdAt: ctx.now,
    }),
    "stopAssignment",
  );
}

function endStop(ctx: Context) {
  const old = tenantRow(mockDb.stopAssignments, ctx.tenantId, ctx.id);
  const validTo = tenantDate(ctx.tenantId, new Date(ctx.now));
  if (old.validTo !== null || validTo < old.validFrom) throw new ApiFailure("conflict");
  return update(
    mockDb.stopAssignments,
    old,
    input(StopAssignmentSchema, {
      ...old,
      validTo,
    }),
    "stopAssignment",
    ["validTo"],
  );
}

function decide(ctx: Context) {
  const old = tenantRow(mockDb.routeSuggestions, ctx.tenantId, ctx.id);
  if (old.decision !== "pending") throw new ApiFailure("conflict");
  const body = input(RouteSuggestionDecisionInputSchema, ctx.raw);
  return update(
    mockDb.routeSuggestions,
    old,
    input(RouteSuggestionSchema, {
      ...old,
      ...body,
      decidedAt: ctx.now,
      decidedByStaffProfileId: ctx.staffId,
    }),
    "routeSuggestion",
    ["decision", "decidedAt", "decidedByStaffProfileId"],
  );
}

export const m52WriteHandlers = [
  writeM52("post", "/transport-routes", MANAGE, (ctx) => saveRoute(ctx, false)),
  writeM52("patch", "/transport-routes/:id", MANAGE, (ctx) => saveRoute(ctx, true)),
  writeM52("post", "/vehicles", MANAGE, (ctx) => saveVehicle(ctx, false)),
  writeM52("patch", "/vehicles/:id", MANAGE, (ctx) => saveVehicle(ctx, true)),
  writeM52("post", "/driver-assignments", MANAGE, addDriver),
  writeM52("post", "/stop-assignments", MANAGE, addStop),
  writeM52("post", "/stop-assignments/:id/end", MANAGE, endStop),
  writeM52("post", "/route-suggestions/:id/decide", MANAGE, decide),
];
