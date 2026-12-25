import { DailyTripsInputSchema, type TransportTrip } from "@nexus/contracts";
import { ApiFailure } from "../context";
import { mockDb } from "../db";
import { allowedAt } from "./m02Granting";
import {
  dutyStaff,
  type Context,
  type Result,
  MANAGE,
  input,
  tenantRow,
  writeM52,
} from "./m52-trip-writes";
import { found } from "./route";
import { newId } from "./write";

export const leaders = new WeakMap<
  TransportTrip,
  { leaderId: string | null; minimumAge: number | null }
>();
export const originalVehicles = new WeakMap<TransportTrip, string>();
export const scheduled = new WeakMap<TransportTrip, { driver: string; riders: Set<string> }>();
function scheduleTrips(ctx: Context): Result {
  const { tenantId } = ctx;
  const body = input(DailyTripsInputSchema, ctx.raw);
  const route = tenantRow(mockDb.transportRoutes, tenantId, body.routeId);
  const campus = tenantRow(mockDb.campuses, tenantId, route.campusId);
  if (!allowedAt(ctx.viewer, MANAGE, campus.institutionId, campus.id))
    throw new ApiFailure("not_found");
  const vehicle = tenantRow(mockDb.vehicles, tenantId, body.vehicleId);
  const driver = tenantRow(mockDb.roleProfiles, tenantId, body.driverStaffProfileId);
  if (
    driver.kind !== "staff" ||
    driver.institutionId !== campus.institutionId ||
    (driver.campusId && driver.campusId !== campus.id)
  )
    throw new ApiFailure("not_found");
  if (!route.active || !vehicle.active || driver.status !== "active")
    throw new ApiFailure("conflict");
  let skipped = 0,
    missing = 0;
  const changes: Array<() => void> = [];
  for (let time = Date.parse(body.startsOn); time <= Date.parse(body.endsOn); time += 86400000) {
    const date = new Date(time).toISOString().slice(0, 10);
    const cal = mockDb.calendars.find(
      (x) =>
        x.tenantId === tenantId &&
        x.institutionId === campus.institutionId &&
        x.startsOn <= date &&
        date <= x.endsOn,
    );
    if (!cal || cal.holidays.some((x) => x.date === date)) {
      if (body.replaceTripId) throw new ApiFailure("conflict");
      skipped++;
      continue;
    }
    if (driver.effectiveFrom > date || (driver.effectiveTo && driver.effectiveTo < date))
      throw new ApiFailure("conflict");
    if (
      mockDb.transportTrips.some(
        (t) =>
          t.tenantId === tenantId &&
          t.date === date &&
          originalVehicles.has(t) &&
          (originalVehicles.get(t) === vehicle.id ||
            (t.status === "running" &&
              (t.vehicleId === vehicle.id || scheduled.get(t)?.driver === driver.id))),
      )
    )
      throw new ApiFailure("conflict");
    const current = mockDb.transportTrips.filter(
      (x) =>
        x.tenantId === tenantId &&
        x.routeId === route.id &&
        x.date === date &&
        x.status !== "cancelled",
    );
    const riders = new Set(
      mockDb.stopAssignments
        .filter(
          (x) =>
            x.tenantId === tenantId &&
            x.routeId === route.id &&
            x.validFrom <= date &&
            (!x.validTo || x.validTo >= date),
        )
        .map((x) => x.learnerId),
    );
    if (riders.size > vehicle.seats) throw new ApiFailure("conflict");
    if (body.replaceTripId) {
      const old = found(current.find((x) => x.id === body.replaceTripId));
      if (old.status !== "scheduled") throw new ApiFailure("conflict");
      const original = scheduled.get(old)?.riders ?? riders;
      missing = [...original].filter((id) => !riders.has(id)).length;
      changes.push(() => {
        if (old.vehicleId !== vehicle.id || scheduled.get(old)?.driver !== driver.id) {
          dutyStaff.delete(old);
          leaders.delete(old);
        }
        old.vehicleId = vehicle.id;
        scheduled.set(old, { driver: driver.id, riders: original });
      });
    } else {
      if (current.length) throw new ApiFailure("conflict");
      const trip: TransportTrip = {
        id: newId("trip"),
        tenantId,
        routeId: route.id,
        vehicleId: vehicle.id,
        date,
        status: "scheduled",
        startedAt: null,
        endedAt: null,
        delayMinutes: null,
      };
      changes.push(() => {
        mockDb.transportTrips.push(trip);
        scheduled.set(trip, { driver: driver.id, riders });
      });
    }
  }
  const row = { id: route.id, scheduled: changes.length, skipped, missing };
  return {
    row,
    status: 201,
    targetType: "transportRoute",
    fields: Object.keys(body),
    apply: () => changes.forEach((change) => change()),
  };
}

export const dailyTripsHandler = writeM52("post", "/transport-trips", MANAGE, scheduleTrips);
