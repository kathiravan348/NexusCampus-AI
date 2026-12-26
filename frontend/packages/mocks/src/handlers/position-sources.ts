import {
  PhoneOptionSchema,
  PhoneSampleSchema,
  PositionExpirySchema,
  PositionReceiptSchema,
  SourceSettingsSchema,
  SourceStatusSchema,
  TrackerRegistrationSchema,
  pageSchema,
  type PositionSource,
  type SourceSettings,
  type TransportTrip,
  type VehiclePosition,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";
import { allowedAt } from "./m02Granting";
import { scheduled } from "./m52-daily";
import { mine } from "./m52-duties";
import { MANAGE, input, tenantRow, writeM52, type Result } from "./m52-trip-writes";
import { found, get, list, ok } from "./route";

const TAKE = "m52.attendance.take";
const DAY = 86_400_000;

interface State {
  readonly settings: Map<string, SourceSettings>;
  readonly registered: Map<string, Set<"tracker" | "gps">>;
  readonly source: Map<VehiclePosition, PositionSource>;
  readonly expires: Map<VehiclePosition, number>;
}
const states = new WeakMap<object, State>();
function state(): State {
  let data = states.get(mockDb.vehiclePositions);
  if (!data) {
    data = { settings: new Map(), registered: new Map(), source: new Map(), expires: new Map() };
    states.set(mockDb.vehiclePositions, data);
  }
  return data;
}

/** Past its own expiry a position is no longer shown to anyone; the demo bus also has some still to come. */
export function visible(row: VehiclePosition): boolean {
  if (Date.parse(row.at) > Date.now()) return false;
  const end = state().expires.get(row);
  return end === undefined || end > Date.now();
}

function rule(vehicleId: string): SourceSettings {
  return (
    state().settings.get(vehicleId) ?? {
      vehicleId,
      main: "tracker",
      backup: null,
      silence: 120,
      days: null,
    }
  );
}

/** Seconds without a position after which a vehicle counts as silent. */
export const silenceOf = (vehicleId: string): number => rule(vehicleId).silence;

function active(trip: TransportTrip): PositionSource | null {
  const { main, backup, silence } = rule(trip.vehicleId);
  const recent = new Set(
    mockDb.vehiclePositions
      .filter(
        (p) =>
          p.tripId === trip.id &&
          p.vehicleId === trip.vehicleId &&
          visible(p) &&
          Date.parse(p.at) <= Date.now() &&
          Date.parse(p.at) >= Date.now() - silence * 1000,
      )
      .map((p) => state().source.get(p) ?? "tracker"),
  );
  if (recent.has(main)) return main;
  return backup && recent.has(backup) ? backup : null;
}

function vehicleOf(tenantId: string, id: string | undefined) {
  const vehicle = tenantRow(mockDb.vehicles, tenantId, id);
  if (!vehicle.active) throw new ApiFailure("not_found");
  return vehicle;
}

function status(tenantId: string, vehicleId: string) {
  const trip = ofTenant(mockDb.transportTrips, tenantId).find(
    (t) => t.vehicleId === vehicleId && t.status === "running",
  );
  return {
    ...rule(vehicleId),
    active: trip ? active(trip) : null,
    registered: [...(state().registered.get(vehicleId) ?? [])],
  };
}

function phoneOptions(viewer: Viewer, trip: TransportTrip) {
  const { tenantId, personId } = viewer;
  const vehicle = tenantRow(mockDb.vehicles, tenantId, trip.vehicleId);
  if (trip.status !== "running" || trip.date !== tenantDate(tenantId) || !vehicle.active) return [];
  const route = tenantRow(mockDb.transportRoutes, tenantId, trip.routeId);
  const campus = tenantRow(mockDb.campuses, tenantId, route.campusId);
  if (!allowedAt(viewer, TAKE, campus.institutionId, campus.id)) return [];
  const driver =
    scheduled.get(trip)?.driver ??
    ofTenant(mockDb.driverAssignments, tenantId).find(
      (a) =>
        a.vehicleId === trip.vehicleId &&
        a.validFrom <= trip.date &&
        (!a.validTo || a.validTo >= trip.date),
    )?.driverStaffProfileId;
  const isDriver = ofTenant(mockDb.roleProfiles, tenantId).some(
    (p) => p.id === driver && p.personId === personId && p.status === "active",
  );
  const { main, backup } = rule(trip.vehicleId);
  const current = active(trip);
  return (["driver", "staff"] as const)
    .filter((s) => (s === "driver" ? isDriver : Boolean(mine(viewer, trip))))
    .filter((s) => s === main || s === backup)
    .map((source) => ({
      tripId: trip.id,
      vehicleId: trip.vehicleId,
      route: route.name,
      source,
      available: source === main || current !== main,
    }));
}

function change(
  tenantId: string,
  vehicleId: string,
  fields: string[],
  targetType: string,
  apply: () => void,
): Result {
  const result: Result = {
    row: { id: vehicleId },
    status: 200,
    targetType,
    fields,
    apply: () => {
      apply();
      result.body = SourceStatusSchema.parse(status(tenantId, vehicleId));
    },
  };
  return result;
}

export const positionHandlers = [
  get("/position-sources/:vehicleId", { module: "M52", permission: MANAGE }, (ctx) => {
    const vehicle = vehicleOf(ctx.viewer.tenantId, ctx.params["vehicleId"]);
    return ok(SourceStatusSchema, status(ctx.viewer.tenantId, vehicle.id));
  }),
  writeM52("post", "/position-sources", MANAGE, (ctx) => {
    const body = input(SourceSettingsSchema, ctx.raw);
    vehicleOf(ctx.tenantId, body.vehicleId);
    const fields = ["main", "backup", "days", "silence"];
    return change(ctx.tenantId, body.vehicleId, fields, "vehicleSource", () =>
      state().settings.set(body.vehicleId, body),
    );
  }),
  // The demo cannot check a certificate, only its shape: no device talks to the browser.
  writeM52("post", "/position-certificates", MANAGE, (ctx) => {
    const body = input(TrackerRegistrationSchema, ctx.raw);
    vehicleOf(ctx.tenantId, body.vehicleId);
    const live = new Set(state().registered.get(body.vehicleId));
    if (live.has(body.source) === (body.certificate !== null)) throw new ApiFailure("conflict");
    if (body.certificate === null) live.delete(body.source);
    else live.add(body.source);
    const fields = ["source", "certificate"];
    return change(ctx.tenantId, body.vehicleId, fields, "vehicleTracker", () =>
      state().registered.set(body.vehicleId, live),
    );
  }),
  writeM52("post", "/position-expiry", MANAGE, (ctx) => {
    const body = input(PositionExpirySchema, ctx.raw);
    const trip = tenantRow(mockDb.transportTrips, ctx.tenantId, body.tripId);
    vehicleOf(ctx.tenantId, body.vehicleId);
    const at = Date.parse(body.at);
    const row = found(
      mockDb.vehiclePositions.find(
        (p) =>
          p.tripId === trip.id &&
          p.vehicleId === body.vehicleId &&
          Date.parse(p.at) === at &&
          visible(p),
      ),
    );
    return change(ctx.tenantId, body.vehicleId, ["eventAt", "days"], "vehicleSource", () =>
      state().expires.set(row, at + body.days * DAY),
    );
  }),
  get("/position-phones", { module: "M52", permission: TAKE }, (ctx) =>
    list(
      ctx,
      ofTenant(mockDb.transportTrips, ctx.viewer.tenantId).flatMap((t) =>
        phoneOptions(ctx.viewer, t),
      ),
      pageSchema(PhoneOptionSchema),
    ),
  ),
  writeM52(
    "post",
    "/position-phones",
    TAKE,
    (ctx) => {
      const { source, ...position } = input(PhoneSampleSchema, ctx.raw);
      const trip = tenantRow(mockDb.transportTrips, ctx.tenantId, position.tripId);
      if (
        trip.vehicleId !== position.vehicleId ||
        !phoneOptions(ctx.viewer, trip).some((o) => o.source === source && o.available)
      )
        throw new ApiFailure("not_found");
      if (Math.abs(Date.now() - Date.parse(position.at)) > 30_000) throw new ApiFailure("conflict");
      return {
        row: { id: trip.id },
        body: PositionReceiptSchema.parse({ at: position.at, accepted: true }),
        status: 200,
        targetType: "vehiclePosition",
        fields: ["source", "at"],
        apply: () => {
          const { days } = rule(position.vehicleId);
          mockDb.vehiclePositions.push(position);
          state().source.set(position, source);
          if (days) state().expires.set(position, Date.parse(position.at) + days * DAY);
        },
      };
    },
    true,
  ),
];
