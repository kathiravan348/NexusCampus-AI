import {
  BusManifestSchema,
  BusTransferSchema,
  ReplacementSchema,
  type TransportTrip,
  type BusManifest,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";
import { allowedAt } from "./m02Granting";
import { scheduled, originalVehicles } from "./m52-daily";
import { mine } from "./m52-duties";
import { MANAGE, tenantRow, dutyStaff, writeM52, input } from "./m52-trip-writes";
import { get, ok } from "./route";
import { json } from "./write";
const TAKE = "m52.attendance.take";
type Change = {
  at: string;
  original: string;
  replacement: string;
  confirmed: Map<string, { staff: string; clientId: string; at: string }>;
};
const changes = new WeakMap<TransportTrip, Change>();
export function passengers(trip: TransportTrip, change = changes.get(trip)) {
  if (!change) return [];
  const expected = new Set<string>();
  const { tenantId } = trip;
  for (const scan of ofTenant(mockDb.boardingScans, tenantId)
    .filter((x) => x.tripId === trip.id && Date.parse(x.at) <= Date.parse(change.at))
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.id.localeCompare(b.id))) {
    if (scan.event === "boarded") expected.add(scan.learnerId);
    if (scan.event === "alighted") expected.delete(scan.learnerId);
  }
  for (const id of change.confirmed.keys()) expected.add(id);
  return [...expected].sort().map((id) => {
    const learner = tenantRow(mockDb.learners, tenantId, id);
    const person = tenantRow(mockDb.people, tenantId, learner.personId);
    return {
      id,
      name: person.preferredName || person.legalName,
      transferred: change.confirmed.has(id),
    };
  });
}
function view(
  viewer: Viewer,
  trip: TransportTrip,
  manager: boolean,
  at = new Date().toISOString(),
): BusManifest {
  const { tenantId } = viewer;
  const route = tenantRow(mockDb.transportRoutes, tenantId, trip.routeId);
  const campus = tenantRow(mockDb.campuses, tenantId, route.campusId);
  if (
    !["running", "completed"].includes(trip.status) ||
    (manager
      ? !allowedAt(viewer, MANAGE, campus.institutionId, campus.id)
      : !mine(viewer, trip) || trip.date !== tenantDate(tenantId, at))
  )
    throw new ApiFailure("not_found");
  const change = changes.get(trip);
  const vehicle = tenantRow(mockDb.vehicles, tenantId, trip.vehicleId);
  const choices: BusManifest["choices"] = [];
  if (
    manager &&
    !change &&
    dutyStaff.get(trip)?.takerId &&
    trip.status === "running" &&
    trip.date === tenantDate(tenantId)
  ) {
    const riders = new Set(
      ofTenant(mockDb.stopAssignments, tenantId)
        .filter(
          (d) =>
            d.routeId === route.id &&
            d.validFrom <= trip.date &&
            (!d.validTo || d.validTo >= trip.date),
        )
        .map((d) => d.learnerId),
    );
    const busy = ofTenant(mockDb.transportTrips, tenantId).filter(
      (t) =>
        t.id !== trip.id && t.date === trip.date && ["scheduled", "running"].includes(t.status),
    );
    for (const a of ofTenant(mockDb.driverAssignments, tenantId)) {
      if (
        a.validFrom > trip.date ||
        (a.validTo && a.validTo < trip.date) ||
        a.vehicleId === trip.vehicleId ||
        ofTenant(mockDb.transportTrips, tenantId).some(
          (t) => t.date === trip.date && originalVehicles.get(t) === a.vehicleId,
        ) ||
        busy.some(
          (t) => t.vehicleId === a.vehicleId || scheduled.get(t)?.driver === a.driverStaffProfileId,
        )
      )
        continue;
      const v = tenantRow(mockDb.vehicles, tenantId, a.vehicleId);
      const driver = tenantRow(mockDb.roleProfiles, tenantId, a.driverStaffProfileId);
      if (
        !v.active ||
        v.seats < riders.size ||
        (v.fitnessCertificateExpiresOn && v.fitnessCertificateExpiresOn < trip.date) ||
        driver.kind !== "staff" ||
        driver.status !== "active" ||
        driver.effectiveFrom > trip.date ||
        (driver.effectiveTo && driver.effectiveTo < trip.date) ||
        driver.institutionId !== campus.institutionId ||
        (driver.campusId && driver.campusId !== campus.id)
      )
        continue;
      const p = tenantRow(mockDb.people, tenantId, driver.personId);
      choices.push({ id: a.id, plate: v.plate, driver: p.preferredName || p.legalName });
    }
  }
  return {
    id: trip.id,
    original: change?.original ?? vehicle.plate,
    replacement: change?.replacement ?? null,
    choices,
    riders: passengers(trip),
  };
}
export const transferHandlers = [
  get("/transport-trips/:id/breakdown", { module: "M52", permission: MANAGE }, (ctx) =>
    ok(
      BusManifestSchema,
      view(
        ctx.viewer,
        tenantRow(mockDb.transportTrips, ctx.viewer.tenantId, ctx.params["id"]),
        true,
      ),
    ),
  ),
  get("/transport-trips/:id/transfer", { module: "M52", permission: TAKE }, (ctx) =>
    ok(
      BusManifestSchema,
      view(
        ctx.viewer,
        tenantRow(mockDb.transportTrips, ctx.viewer.tenantId, ctx.params["id"]),
        false,
      ),
    ),
  ),
  writeM52("post", "/transport-trips/:id/breakdown", MANAGE, (ctx) => {
    const body = input(ReplacementSchema, ctx.raw);
    const trip = tenantRow(mockDb.transportTrips, ctx.tenantId, ctx.id);
    const current = view(ctx.viewer, trip, true);
    const choice = current.choices.find((x) => x.id === body.assignmentId);
    if (!choice) throw new ApiFailure("conflict");
    const a = tenantRow(mockDb.driverAssignments, ctx.tenantId, choice.id);
    const change: Change = {
      at: ctx.now,
      original: current.original,
      replacement: choice.plate,
      confirmed: new Map(),
    };
    return {
      status: 200,
      targetType: "busReplacement",
      fields: ["vehicleId", "driverStaffProfileId"],
      row: { ...current, choices: [], replacement: choice.plate, riders: passengers(trip, change) },
      apply() {
        changes.set(trip, change);
        originalVehicles.set(trip, trip.vehicleId);
        trip.vehicleId = a.vehicleId;
        scheduled.set(trip, {
          driver: a.driverStaffProfileId,
          riders: scheduled.get(trip)?.riders ?? new Set(),
        });
      },
    };
  }),
  writeM52(
    "post",
    "/bus-transfers",
    TAKE,
    (ctx) => {
      const body = input(BusTransferSchema, ctx.raw);
      const trip = tenantRow(mockDb.transportTrips, ctx.tenantId, body.tripId);
      const row = view(ctx.viewer, trip, false, body.at);
      const change = changes.get(trip);
      const rider = row.riders.find((x) => x.id === body.learnerId);
      if (
        !change ||
        !rider ||
        Date.parse(body.at) < Date.parse(change.at) ||
        Date.parse(body.at) > Date.parse(ctx.now)
      )
        throw new ApiFailure("conflict");
      const prior = change.confirmed.get(rider.id);
      if (
        prior &&
        prior.clientId === body.clientId &&
        prior.staff === ctx.staffId &&
        prior.at === body.at
      )
        return json(row);
      if (
        prior ||
        [...change.confirmed.values()].some((x) => x.clientId === body.clientId) ||
        change.confirmed.size >= tenantRow(mockDb.vehicles, ctx.tenantId, trip.vehicleId).seats
      )
        throw new ApiFailure("conflict");
      rider.transferred = true;
      return {
        status: 200,
        row,
        targetType: "busTransfer",
        fields: ["learnerId", "at"],
        apply() {
          change.confirmed.set(rider.id, {
            staff: ctx.staffId,
            clientId: body.clientId,
            at: body.at,
          });
        },
      };
    },
    true,
  ),
];
