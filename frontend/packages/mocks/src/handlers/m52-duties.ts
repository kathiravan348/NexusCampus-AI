import {
  BoardingScanInputSchema,
  BusDutySchema,
  BusDutyInputSchema,
  BusRosterSchema,
  pageSchema,
  type TransportTrip,
} from "@nexus/contracts";
import { ApiFailure, tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";
import { allowedAt } from "./m02Granting";
import { leaders, scheduled } from "./m52-daily";
import { MANAGE, tenantRow, writeM52, dutyStaff, input, recordScan } from "./m52-trip-writes";
import { get, ok, list } from "./route";

export const originalVehicles = new WeakMap<TransportTrip, string>();
const TAKE = "m52.attendance.take";
function options(viewer: Viewer, trip: TransportTrip) {
  const { tenantId } = viewer;
  const route = tenantRow(mockDb.transportRoutes, tenantId, trip.routeId);
  const campus = tenantRow(mockDb.campuses, tenantId, route.campusId);
  const allowed = (v: Viewer, permission: string) =>
    allowedAt(v, permission, campus.institutionId, campus.id);
  const crew = new Set<string | null>();
  const driver = scheduled.get(trip)?.driver;
  if (driver) crew.add(driver);
  for (const a of mockDb.driverAssignments) {
    if (
      a.tenantId !== tenantId ||
      (a.vehicleId !== trip.vehicleId && a.vehicleId !== originalVehicles.get(trip)) ||
      a.validFrom > trip.date ||
      (a.validTo && a.validTo < trip.date)
    )
      continue;
    if (!driver) crew.add(a.driverStaffProfileId);
    crew.add(a.attendantStaffProfileId);
  }
  const candidates = mockDb.roleProfiles.flatMap((p) => {
    if (
      p.tenantId !== tenantId ||
      p.kind !== "staff" ||
      p.status !== "active" ||
      p.institutionId !== campus.institutionId ||
      (p.campusId && p.campusId !== campus.id) ||
      p.effectiveFrom > trip.date ||
      (p.effectiveTo && p.effectiveTo < trip.date)
    )
      return [];
    const user = mockDb.users.find(
      (x) => x.tenantId === tenantId && x.personId === p.personId && x.status === "active",
    );
    if (!user) return [];
    const v = { ...viewer, userId: user.id, personId: p.personId };
    if (!allowed(v, TAKE) || (!crew.has(p.id) && !allowed(v, "m17.attendance.mark"))) return [];
    const person = tenantRow(mockDb.people, tenantId, p.personId);
    return [{ id: p.id, name: person.preferredName ?? person.legalName }];
  });
  return { route, candidates, allowed };
}

function settings(viewer: Viewer, id: string | undefined) {
  const trip = tenantRow(mockDb.transportTrips, viewer.tenantId, id);
  const { candidates, allowed } = options(viewer, trip);
  if (!allowed(viewer, MANAGE)) throw new ApiFailure("not_found");
  return {
    trip,
    row: { id: trip.id, takerId: null, backupId: null, ...dutyStaff.get(trip), candidates },
  };
}
export function mine(viewer: Viewer, trip: TransportTrip) {
  const duty = dutyStaff.get(trip);
  if (!duty) return;
  const { candidates, route } = options(viewer, trip);
  const candidate = candidates.find(
    (c) =>
      (c.id === duty.takerId || c.id === duty.backupId) &&
      mockDb.roleProfiles.some(
        (x) => x.id === c.id && x.tenantId === viewer.tenantId && x.personId === viewer.personId,
      ),
  );
  if (!candidate) return;
  const riders = mockDb.stopAssignments
    .filter(
      (x) =>
        x.tenantId === viewer.tenantId &&
        x.routeId === route.id &&
        x.validFrom <= trip.date &&
        (!x.validTo || x.validTo >= trip.date),
    )
    .map((a) => {
      const learner = tenantRow(mockDb.learners, viewer.tenantId, a.learnerId);
      const person = tenantRow(mockDb.people, viewer.tenantId, learner.personId);
      return {
        learnerId: a.learnerId,
        name: person.preferredName ?? person.legalName,
        stopId: a.stopId,
        stop: route.stops.find((x) => x.id === a.stopId)?.name ?? a.stopId,
        marks: mockDb.boardingScans
          .filter(
            (x) =>
              x.tenantId === viewer.tenantId && x.tripId === trip.id && x.learnerId === a.learnerId,
          )
          .map((x) => {
            const p = tenantRow(mockDb.roleProfiles, viewer.tenantId, x.recordedByStaffProfileId);
            const staff = tenantRow(mockDb.people, viewer.tenantId, p.personId);
            return { event: x.event, staffName: staff.preferredName ?? staff.legalName };
          }),
      };
    });
  return {
    vehicleId: trip.vehicleId,
    stops: route.stops.map((x) => x.name),
    dispatchPhone: (duty as { dispatchPhone?: string | null }).dispatchPhone ?? null,
    id: trip.id,
    date: trip.date,
    route: route.name,
    completed: trip.status === "completed",
    running: trip.status === "running",
    riders,
  };
}
export const dutyHandlers = [
  get("/transport-trips/:id/duty", { module: "M52", permission: MANAGE }, (ctx) =>
    ok(BusDutySchema, settings(ctx.viewer, ctx.params["id"]).row),
  ),
  writeM52("post", "/transport-trips/:id/duty", MANAGE, (ctx) => {
    const { trip, row } = settings(ctx.viewer, ctx.id);
    const change = input(BusDutyInputSchema, ctx.raw);
    if (!["scheduled", "running"].includes(trip.status)) throw new ApiFailure("conflict");
    for (const id of [change.takerId, change.backupId])
      if (id && !row.candidates.some((c) => c.id === id)) throw new ApiFailure("not_found");
    return {
      row: { ...row, ...change },
      status: 200,
      targetType: "transportTrip",
      fields: ["takerId", "backupId"],
      apply: () => {
        dutyStaff.set(trip, change);
        if (!change.takerId) leaders.delete(trip);
      },
    };
  }),
  get("/bus-duties", { module: "M52", permission: TAKE }, (ctx) => {
    const rows = mockDb.transportTrips.flatMap((trip) => {
      if (
        trip.tenantId !== ctx.viewer.tenantId ||
        trip.date !== tenantDate(ctx.viewer.tenantId) ||
        !["scheduled", "running", "completed"].includes(trip.status)
      )
        return [];
      return mine(ctx.viewer, trip) ?? [];
    });
    return list(ctx, rows, pageSchema(BusRosterSchema));
  }),
  writeM52(
    "post",
    "/bus-duty-scans",
    TAKE,
    (ctx) => {
      const body = input(BoardingScanInputSchema, ctx.raw);
      const trip = tenantRow(mockDb.transportTrips, ctx.tenantId, body.tripId);
      if (
        !mine(ctx.viewer, trip)?.riders.some(
          (x) => x.learnerId === body.learnerId && x.stopId === body.stopId,
        )
      )
        throw new ApiFailure("not_found");
      if (
        tenantDate(ctx.tenantId, body.at) !== trip.date ||
        !trip.startedAt ||
        Date.parse(body.at) < Date.parse(trip.startedAt) ||
        Date.parse(body.at) > Date.now()
      )
        throw new ApiFailure("conflict");
      return recordScan(ctx);
    },
    true,
  ),
];
