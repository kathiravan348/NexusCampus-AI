import {
  BoardingEventSchema,
  BoardingScanSchema,
  DelayAlertSchema,
  DriverAssignmentSchema,
  RouteStopSchema,
  RouteSuggestionDecisionSchema,
  RouteSuggestionKindSchema,
  RouteSuggestionSchema,
  StopAssignmentSchema,
  TransportRouteSchema,
  TransportTripSchema,
  TransportTripStatusSchema,
  VehiclePositionSchema,
  VehicleSchema,
} from "@nexus/contracts";
import { describe, expect, it } from "vitest";
import { PERSON, TENANT } from "./ids";
import { LEARNER } from "./ids-stage3";
import * as IDS from "./ids-stage6-transport";
import { ROLE_PROFILES } from "./role-profiles";
import { CAMPUSES, INSTITUTIONS } from "./tenants";
import { DRIVER_ASSIGNMENTS, STOP_ASSIGNMENTS, TRANSPORT_ROUTES, VEHICLES } from "./transport";
import {
  BOARDING_SCANS,
  DELAY_ALERTS,
  ROUTE_SUGGESTIONS,
  TRANSPORT_TRIPS,
  VEHICLE_POSITIONS,
} from "./transport-2";
import { learnerProfileOf } from "./visitors-gate";

const tenantIds = Object.values(TENANT);
const routeStops = TRANSPORT_ROUTES.flatMap((route) => route.stops);
const fixtureSets = [
  [TransportRouteSchema, TRANSPORT_ROUTES, Object.values(IDS.TRANSPORT_ROUTE), "m52rt-"],
  [RouteStopSchema, routeStops, Object.values(IDS.ROUTE_STOP), "m52rs-"],
  [VehicleSchema, VEHICLES, Object.values(IDS.VEHICLE), "m52vh-"],
  [DriverAssignmentSchema, DRIVER_ASSIGNMENTS, Object.values(IDS.DRIVER_ASSIGNMENT), "m52da-"],
  [StopAssignmentSchema, STOP_ASSIGNMENTS, Object.values(IDS.STOP_ASSIGNMENT), "m52sa-"],
  [TransportTripSchema, TRANSPORT_TRIPS, Object.values(IDS.TRANSPORT_TRIP), "m52tp-"],
  [BoardingScanSchema, BOARDING_SCANS, Object.values(IDS.BOARDING_SCAN), "m52bs-"],
  [DelayAlertSchema, DELAY_ALERTS, Object.values(IDS.DELAY_ALERT), "m52dl-"],
  [RouteSuggestionSchema, ROUTE_SUGGESTIONS, Object.values(IDS.ROUTE_SUGGESTION), "m52sg-"],
] as const;

const routes = new Map(TRANSPORT_ROUTES.map((route) => [route.id, route]));
const vehicles = new Map(VEHICLES.map((vehicle) => [vehicle.id, vehicle]));
const trips = new Map(TRANSPORT_TRIPS.map((trip) => [trip.id, trip]));
const profiles = new Map(ROLE_PROFILES.map((profile) => [profile.id, profile]));
const learners = new Map<string, string>(
  (Object.keys(LEARNER) as (keyof typeof LEARNER)[]).map((key) => [
    LEARNER[key],
    learnerProfileOf(PERSON[key]),
  ]),
);

function expectStaff(profileId: string, tenantId: string) {
  expect(profiles.get(profileId), profileId).toMatchObject({ tenantId, kind: "staff" });
}

function activeOn(row: { validFrom: string; validTo: string | null }, date: string) {
  return row.validFrom <= date && (row.validTo === null || row.validTo >= date);
}

function expectTripTime(tripId: string, at: string) {
  const trip = trips.get(tripId);
  if (!trip?.startedAt) throw new Error(`Expected a started trip for ${tripId}`);
  expect(Date.parse(at), tripId).toBeGreaterThanOrEqual(Date.parse(trip.startedAt));
  if (trip.endedAt) expect(Date.parse(at), tripId).toBeLessThanOrEqual(Date.parse(trip.endedAt));
  return trip;
}

describe("Stage 6 M52 transport fixtures (NEX-543)", () => {
  it("parses every row and uses each stable fixture ID once", () => {
    const allIds: string[] = [];
    for (const [schema, rows, ids, prefix] of fixtureSets) {
      for (const row of rows) {
        expect(schema.safeParse(row).error, row.id).toBeUndefined();
        expect(row.id.startsWith(prefix), row.id).toBe(true);
        if ("tenantId" in row) expect(tenantIds, row.id).toContain(row.tenantId);
        allIds.push(row.id);
      }
      const expected = ids.flatMap((group) =>
        typeof group === "string" ? group : Object.values(group),
      );
      expect(rows.map((row) => row.id).sort()).toEqual(expected.sort());
    }
    expect(new Set(allIds).size).toBe(allIds.length);
    for (const position of VEHICLE_POSITIONS) {
      expect(VehiclePositionSchema.safeParse(position).error, position.tripId).toBeUndefined();
    }
  });

  it("gives each tenant both directions, ordered stops, and two vehicles", () => {
    for (const tenantId of tenantIds) {
      const ownRoutes = TRANSPORT_ROUTES.filter((route) => route.tenantId === tenantId);
      expect(new Set(ownRoutes.map((route) => route.direction))).toEqual(
        new Set(["to_campus", "from_campus"]),
      );
      const ownVehicles = VEHICLES.filter((vehicle) => vehicle.tenantId === tenantId);
      expect(ownVehicles.length, tenantId).toBeGreaterThanOrEqual(2);
    }
    for (const route of TRANSPORT_ROUTES) {
      expect(
        CAMPUSES.find((campus) => campus.id === route.campusId),
        route.id,
      ).toMatchObject({
        tenantId: route.tenantId,
      });
      expect(route.stops.length, route.id).toBeGreaterThanOrEqual(3);
      expect(route.stops.length, route.id).toBeLessThanOrEqual(6);
      expect(
        route.stops.map((stop) => stop.order),
        route.id,
      ).toEqual(route.stops.map((_, index) => index + 1));
      const times = route.stops.map((stop) => stop.scheduledTime);
      expect(times, route.id).toEqual([...times].sort());
    }
    expect(TRANSPORT_ROUTES.filter((route) => !route.active)).toHaveLength(1);
    expect(VEHICLES.filter((vehicle) => !vehicle.active)).toHaveLength(1);
    expect(VEHICLES.some((vehicle) => vehicle.trackerProvider === null)).toBe(true);
    const expired = VEHICLES.filter(
      ({ fitnessCertificateExpiresOn }) =>
        fitnessCertificateExpiresOn !== null && fitnessCertificateExpiresOn < "2026-12-18",
    );
    expect(expired.length).toBeGreaterThan(0);
  });

  it("links assignments to the tenant's vehicles, staff, learners, routes and stops", () => {
    for (const tenantId of tenantIds) {
      const activeDrivers = DRIVER_ASSIGNMENTS.filter(
        (row) => row.tenantId === tenantId && row.validTo === null,
      );
      expect(activeDrivers.length, tenantId).toBeGreaterThan(0);
      const ownLearners = STOP_ASSIGNMENTS.filter((row) => row.tenantId === tenantId).map(
        (row) => row.learnerId,
      );
      expect(new Set(ownLearners).size, tenantId).toBeGreaterThanOrEqual(3);
    }
    expect(DRIVER_ASSIGNMENTS.filter((row) => row.validTo !== null)).toHaveLength(1);
    expect(STOP_ASSIGNMENTS.filter((row) => row.validTo !== null)).toHaveLength(1);
    for (const assignment of DRIVER_ASSIGNMENTS) {
      const { tenantId, vehicleId, driverStaffProfileId, attendantStaffProfileId } = assignment;
      expect(vehicles.get(vehicleId), assignment.id).toMatchObject({ tenantId });
      expectStaff(driverStaffProfileId, tenantId);
      if (attendantStaffProfileId) {
        expectStaff(attendantStaffProfileId, tenantId);
        expect(attendantStaffProfileId).not.toBe(driverStaffProfileId);
      }
    }
    for (const assignment of STOP_ASSIGNMENTS) {
      const { tenantId, learnerId, routeId, stopId } = assignment;
      expect(profiles.get(learners.get(learnerId) ?? ""), assignment.id).toMatchObject({
        tenantId,
        kind: "learner",
      });
      const route = routes.get(routeId);
      expect(route, assignment.id).toMatchObject({ tenantId });
      expect(
        route?.stops.map((stop) => stop.id),
        assignment.id,
      ).toContain(stopId);
    }
  });

  it("covers every trip status and tracks only vehicles on started trips", () => {
    expect(new Set(TRANSPORT_TRIPS.map((trip) => trip.status))).toEqual(
      new Set(TransportTripStatusSchema.options),
    );
    for (const trip of TRANSPORT_TRIPS) {
      expect(routes.get(trip.routeId), trip.id).toMatchObject({ tenantId: trip.tenantId });
      expect(vehicles.get(trip.vehicleId), trip.id).toMatchObject({ tenantId: trip.tenantId });
      const positions = VEHICLE_POSITIONS.filter((position) => position.tripId === trip.id);
      if (trip.startedAt) {
        const timestamps = new Set(positions.map((position) => position.at));
        expect(timestamps.size, trip.id).toBeGreaterThanOrEqual(3);
      } else {
        expect(positions, trip.id).toHaveLength(0);
      }
    }
    for (const position of VEHICLE_POSITIONS) {
      const trip = expectTripTime(position.tripId, position.at);
      expect(["running", "completed"]).toContain(trip.status);
      expect(position.vehicleId, position.tripId).toBe(trip.vehicleId);
      expect(Object.keys(position).some((key) => /learner/i.test(key))).toBe(false);
    }
  });

  it("keeps distinct scans and appends the correction at the original stop", () => {
    expect(new Set(BOARDING_SCANS.map((scan) => scan.event))).toEqual(
      new Set(BoardingEventSchema.options),
    );
    expect(new Set(BOARDING_SCANS.map((scan) => scan.method))).toEqual(
      new Set(["card", "qr", "manual"]),
    );
    expect(new Set(BOARDING_SCANS.map((scan) => scan.clientId)).size).toBe(BOARDING_SCANS.length);
    expect(BOARDING_SCANS.filter((scan) => scan.deviceId === null)).toHaveLength(1);
    for (const scan of BOARDING_SCANS) {
      const trip = expectTripTime(scan.tripId, scan.at);
      expect(scan.tenantId, scan.id).toBe(trip.tenantId);
      expect(profiles.get(learners.get(scan.learnerId) ?? ""), scan.id).toMatchObject({
        tenantId: scan.tenantId,
        kind: "learner",
      });
      const stopIds = routes.get(trip.routeId)?.stops.map((stop) => stop.id);
      expect(stopIds, scan.id).toContain(scan.stopId);
      expect(
        STOP_ASSIGNMENTS.filter((row) => activeOn(row, trip.date)),
        scan.id,
      ).toContainEqual(
        expect.objectContaining({
          tenantId: scan.tenantId,
          routeId: trip.routeId,
          stopId: scan.stopId,
          learnerId: scan.learnerId,
        }),
      );
      const drivers = DRIVER_ASSIGNMENTS.filter(
        (row) =>
          row.tenantId === scan.tenantId &&
          row.vehicleId === trip.vehicleId &&
          activeOn(row, trip.date),
      ).flatMap((row) => [row.driverStaffProfileId, row.attendantStaffProfileId]);
      expect(drivers, scan.id).toContain(scan.recordedByStaffProfileId);
      expectStaff(scan.recordedByStaffProfileId, scan.tenantId);
      if (scan.deviceId !== null) expect(scan.deviceId, scan.id).toMatch(/^dev-m52bus-/);
    }
    const absence = BOARDING_SCANS.find((scan) => scan.id === IDS.BOARDING_SCAN.lsAbsent);
    const correction = BOARDING_SCANS.find((scan) => scan.id === IDS.BOARDING_SCAN.lsCorrection);
    if (!absence || !correction) throw new Error("Expected both original and correcting scans");
    expect(absence.event).toBe("absent");
    expect(correction).toMatchObject({
      event: "boarded",
      tripId: absence.tripId,
      learnerId: absence.learnerId,
      stopId: absence.stopId,
    });
    expect(Date.parse(correction.at)).toBeGreaterThan(Date.parse(absence.at));
    expect(BOARDING_SCANS.indexOf(correction)).toBeGreaterThan(BOARDING_SCANS.indexOf(absence));
  });

  it("links alerts to the delay and covers AI kinds and decisions with same-tenant staff", () => {
    const delayed = TRANSPORT_TRIPS.filter((trip) => (trip.delayMinutes ?? 0) > 0);
    expect(delayed).toHaveLength(1);
    expect(DELAY_ALERTS.map((alert) => alert.tripId)).toEqual(delayed.map((trip) => trip.id));
    for (const alert of DELAY_ALERTS) {
      const trip = expectTripTime(alert.tripId, alert.sentAt);
      expect(alert.tenantId).toBe(trip.tenantId);
      expect(alert.delayMinutes).toBe(trip.delayMinutes);
      expectStaff(alert.sentByStaffProfileId, alert.tenantId);
    }
    expect(new Set(ROUTE_SUGGESTIONS.map((row) => row.kind))).toEqual(
      new Set(RouteSuggestionKindSchema.options),
    );
    expect(new Set(ROUTE_SUGGESTIONS.map((row) => row.decision))).toEqual(
      new Set(RouteSuggestionDecisionSchema.options),
    );
    for (const row of ROUTE_SUGGESTIONS) {
      expect(routes.get(row.routeId), row.id).toMatchObject({ tenantId: row.tenantId });
      if (row.decidedByStaffProfileId && row.decidedAt) {
        expectStaff(row.decidedByStaffProfileId, row.tenantId);
        expect(Date.parse(row.decidedAt), row.id).toBeGreaterThan(Date.parse(row.createdAt));
      }
    }
  });

  it("uses each tenant's local calendar date for started trips", () => {
    for (const trip of TRANSPORT_TRIPS) {
      if (!trip.startedAt) continue;
      const institution = INSTITUTIONS.find((row) => row.tenantId === trip.tenantId);
      if (!institution) throw new Error(`Missing institution for ${trip.id}`);
      const localDate = new Intl.DateTimeFormat("sv-SE", {
        timeZone: institution.locale.timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      });
      expect(localDate.format(new Date(trip.startedAt)), trip.id).toBe(trip.date);
    }
  });

  it("keeps contact details out of fixtures and learner names out of alerts and AI text", () => {
    const text = JSON.stringify([...fixtureSets.map(([, rows]) => rows), VEHICLE_POSITIONS]);
    expect(text).not.toMatch(/\d{8,}/);
    expect(text).not.toMatch(/\+\d[\d ()-]{5,}\d|"(?:\(\d{2,4}\)|\d{2,4})[ -]\d{3}[ -]\d{4}"/);
    expect(text).not.toMatch(/[^\s@"]+@[^\s@"]+\.[a-z]+/i);
    const publicText = [
      ...DELAY_ALERTS.map((alert) => alert.message),
      ...ROUTE_SUGGESTIONS.flatMap((row) => [row.summary, ...row.reasons]),
    ].join(" ");
    for (const learnerId of Object.values(LEARNER)) {
      const [, , givenName] = learnerId.split("-");
      expect(publicText).not.toMatch(new RegExp(`\\b${givenName}\\b`, "i"));
      expect(publicText).not.toContain(learnerId);
    }
    for (const suggestion of ROUTE_SUGGESTIONS) {
      for (const reason of suggestion.reasons) {
        expect(reason, suggestion.id).toMatch(/\b(?:vehicle positions|traffic|timetable)\b/i);
      }
    }
  });
});
