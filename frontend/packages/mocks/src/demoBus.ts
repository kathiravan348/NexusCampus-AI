import type { RouteStop, TransportTrip, VehiclePosition } from "@nexus/contracts";
import { ofTenant, tenantDate } from "./context";
import { mockDb } from "./db";

const MINUTE = 60_000;
const STEP = 15_000;
/** The first bus is on time, the second is 12 minutes late. */
const BUSES = [
  { tenantId: "ten-rv", late: 0 },
  { tenantId: "ten-nb", late: 12 },
] as const;

/**
 * Puts one made-up bus on the road for the demo in the browser, so that the live map shows something (NEX-849).
 * It passed the first stop 9 minutes ago, reaches the last one in 11 minutes and then sends nothing more.
 * Never used by tests of the mock API, which keep the fixed demo data.
 */
export function startDemoBus(now = Date.now()): void {
  for (const { tenantId, late } of BUSES) {
    const base = ofTenant(mockDb.transportRoutes, tenantId).find(
      (route) => route.direction === "to_campus" && route.active,
    );
    const vehicle = ofTenant(mockDb.vehicles, tenantId).find((row) => row.kind === "minibus");
    const zone = ofTenant(mockDb.institutions, tenantId)[0]?.locale.timeZone;
    if (!base || !vehicle || !zone) continue;
    const first = now - 9 * MINUTE;
    const clock = new Intl.DateTimeFormat("en-GB", {
      timeZone: zone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    const stops: RouteStop[] = [...base.stops]
      .sort((a, b) => a.order - b.order)
      .map((stop, index) => ({
        ...stop,
        scheduledTime: clock.format(first + (index * 10 - late) * MINUTE),
      }));
    // A timetable cannot run past midnight; just around it the demo has no bus.
    if (stops.some((stop, i) => i > 0 && stop.scheduledTime < stops[i - 1]!.scheduledTime))
      continue;
    const route = {
      ...base,
      id: `${base.id}-live`,
      code: `${base.code}-LIVE`.slice(0, 16),
      name: "Demo bus on the road",
      stops,
    };
    const trip: TransportTrip = {
      id: `trip-live-${tenantId}`,
      tenantId,
      routeId: route.id,
      vehicleId: vehicle.id,
      date: tenantDate(tenantId, new Date(now)),
      status: "running",
      startedAt: new Date(first - 5 * MINUTE).toISOString(),
      endedAt: null,
      delayMinutes: null,
    };
    mockDb.transportRoutes = [...mockDb.transportRoutes, route];
    mockDb.transportTrips = [...mockDb.transportTrips, trip];
    mockDb.stopAssignments = [
      ...mockDb.stopAssignments,
      ...mockDb.stopAssignments
        .filter((row) => row.routeId === base.id)
        .map((row) => ({ ...row, id: `${row.id}-live`, routeId: route.id })),
    ];
    mockDb.vehiclePositions.push(...drive(trip, stops, first));
  }
}

function drive(trip: TransportTrip, stops: readonly RouteStop[], first: number): VehiclePosition[] {
  const parts = (10 * MINUTE) / STEP;
  const rows: VehiclePosition[] = [];
  stops.forEach((from, index) => {
    const to = stops[index + 1];
    for (let part = 0; part < (to ? parts : 1); part += 1) {
      const share = part / parts;
      rows.push({
        vehicleId: trip.vehicleId,
        tripId: trip.id,
        at: new Date(first + (index * parts + part) * STEP).toISOString(),
        latitude: to ? from.latitude + share * (to.latitude - from.latitude) : from.latitude,
        longitude: to ? from.longitude + share * (to.longitude - from.longitude) : from.longitude,
        speedKph: 25,
      });
    }
  });
  return rows;
}
