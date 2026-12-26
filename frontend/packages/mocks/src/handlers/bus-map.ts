import { hasLocation, LiveBusSchema, pageSchema, type LiveBus } from "@nexus/contracts";
import { ofTenant, tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";
import { allowedAt } from "./m02Granting";
import { localToUtcIso } from "./m66-occasions-store";
import { MANAGE, tenantRow } from "./m52-trip-writes";
import { silenceOf, visible } from "./position-sources";
import { get, list } from "./route";

const MINUTE = 60_000;

/** Running trips today of the viewer's own children (or of the learner who asks), with the stops they use. */
export function ownBuses(viewer: Viewer): Map<string, Set<string>> {
  const { tenantId, personId } = viewer;
  const today = tenantDate(tenantId);
  const people = new Set(
    ofTenant(mockDb.guardianRelationships, tenantId)
      .filter(
        (g) =>
          g.guardianPersonId === personId &&
          g.parentalResponsibility &&
          g.pickupRight !== "court_restricted" &&
          g.effectiveFrom <= today &&
          (!g.effectiveTo || g.effectiveTo >= today),
      )
      .map((g) => g.learnerPersonId),
  );
  const learners = new Set(
    ofTenant(mockDb.learners, tenantId)
      .filter((l) => l.personId === personId || people.has(l.personId))
      .map((l) => l.id),
  );
  const found = new Map<string, Set<string>>();
  for (const trip of running(tenantId))
    for (const row of ofTenant(mockDb.stopAssignments, tenantId))
      if (
        row.routeId === trip.routeId &&
        learners.has(row.learnerId) &&
        row.validFrom <= trip.date &&
        (!row.validTo || row.validTo >= trip.date)
      )
        found.set(trip.id, (found.get(trip.id) ?? new Set()).add(row.stopId));
  return found;
}

function running(tenantId: string) {
  return ofTenant(mockDb.transportTrips, tenantId).filter(
    (trip) => trip.status === "running" && trip.date === tenantDate(tenantId),
  );
}

export const busMapHandlers = [
  get("/bus-map", { module: "M52", permission: "m52.transport.read" }, (ctx) => {
    const { tenantId } = ctx.viewer;
    const own = ownBuses(ctx.viewer);
    const rows: LiveBus[] = [];
    for (const trip of running(tenantId)) {
      const route = tenantRow(mockDb.transportRoutes, tenantId, trip.routeId);
      const campus = tenantRow(mockDb.campuses, tenantId, route.campusId);
      const office = allowedAt(ctx.viewer, MANAGE, campus.institutionId, campus.id);
      if (!office && !own.has(trip.id)) continue;
      const zone = tenantRow(mockDb.institutions, tenantId, campus.institutionId).locale.timeZone;
      const points = mockDb.vehiclePositions
        .filter((p) => p.tripId === trip.id && visible(p))
        .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
      const last = points.at(-1);
      const heard = Date.parse(last?.at ?? trip.startedAt!);
      const silent = Date.now() - heard > silenceOf(trip.vehicleId) * 1000;
      const stops = [...route.stops].sort((a, b) => a.order - b.order).filter(hasLocation);
      const planned = stops.map((s) => localToUtcIso(trip.date, s.scheduledTime, zone));
      // A plain stand-in for the server's estimate: a stop is passed once the bus was exactly there.
      const seen = stops.map((s) =>
        points.find((p) => p.latitude === s.latitude && p.longitude === s.longitude),
      );
      const passed = seen.reduce((count, point, index) => (point ? index + 1 : count), 0);
      const from = passed ? Date.parse(seen[passed - 1]!.at) - Date.parse(planned[passed - 1]!) : 0;
      const delay = last ? Math.max(0, Math.floor(from / MINUTE)) : null;
      rows.push({
        tripId: trip.id,
        route: route.name,
        plate: tenantRow(mockDb.vehicles, tenantId, trip.vehicleId).plate,
        at: last?.at ?? null,
        latitude: last?.latitude ?? null,
        longitude: last?.longitude ?? null,
        silent,
        delayMinutes: delay,
        late: (delay ?? 0) >= 10,
        stops: stops
          .map((stop, index) => ({
            id: stop.id,
            name: stop.name,
            latitude: stop.latitude,
            longitude: stop.longitude,
            scheduled: planned[index]!,
            arrival:
              silent || !last || index < passed
                ? null
                : new Date(Date.parse(planned[index]!) + from).toISOString(),
            passed: index < passed,
          }))
          .filter((stop) => office || own.get(trip.id)!.has(stop.id)),
      });
    }
    return list(
      ctx,
      rows.sort((a, b) => a.route.localeCompare(b.route)),
      pageSchema(LiveBusSchema),
    );
  }),
];
