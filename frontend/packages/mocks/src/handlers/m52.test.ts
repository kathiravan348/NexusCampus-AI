import {
  ApiErrorSchema,
  BoardingScanSchema,
  DelayAlertSchema,
  DriverAssignmentSchema,
  RouteSuggestionSchema,
  StopAssignmentSchema,
  TransportRouteSchema,
  TransportTripSchema,
  VehiclePositionSchema,
  VehicleSchema,
  pageSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MOCK_HEADER, ofTenant } from "../context";
import { mockDb, resetMockDb } from "../db";
import { CAMPUS, TENANT, USER, roleId } from "../fixtures";
import {
  BOARDING_SCAN,
  DELAY_ALERT,
  DRIVER_ASSIGNMENT,
  ROUTE_STOP,
  ROUTE_SUGGESTION,
  STOP_ASSIGNMENT,
  TRANSPORT_ROUTE as ROUTE,
  TRANSPORT_TRIP as TRIP,
  VEHICLE,
} from "../fixtures/ids-stage6-transport";
import { server } from "../node";
import type { Parser } from "./route";

const rv = TENANT.riverside;
const ADMINS = [
  [TENANT.littleSteps, USER.lsPriya],
  [rv, USER.rvHelen],
  [TENANT.northbridge, USER.nbRobert],
  [TENANT.apex, USER.axKarthik],
  [TENANT.harmony, USER.hmWeiLing],
] as const;

const RoutePage = pageSchema(TransportRouteSchema);
const VehiclePage = pageSchema(VehicleSchema);
const TripPage = pageSchema(TransportTripSchema);
const PositionPage = pageSchema(VehiclePositionSchema);
const StopPage = pageSchema(StopAssignmentSchema);
const ScanPage = pageSchema(BoardingScanSchema);
const AlertPage = pageSchema(DelayAlertSchema);
const DriverPage = pageSchema(DriverAssignmentSchema);
const SuggestionPage = pageSchema(RouteSuggestionSchema);

const positions = (id: string) => `/transport-trips/${id}/positions`;
function get(path: string, userId: string = USER.rvHelen, tenantId: string = rv) {
  return fetch(`http://localhost/api/v1${path}`, {
    headers: { [MOCK_HEADER.tenant]: tenantId, [MOCK_HEADER.user]: userId },
  });
}

function enableTransport(tenantId: string) {
  mockDb.entitlements.push({
    tenantId,
    moduleId: "M52",
    enabled: true,
    source: "plan",
    expiresAt: null,
  });
}

async function read<T>(response: Promise<Response>, schema: Parser<{ items: T[] }>) {
  const result = await response;
  expect(result.status, result.url).toBe(200);
  return schema.parse(await result.json()).items;
}

async function expectError(
  response: Promise<Response>,
  status: number,
  code: string,
  filter?: string,
) {
  const result = await response;
  expect(result.status, result.url).toBe(status);
  const { error } = ApiErrorSchema.parse(await result.json());
  expect(error.code).toBe(code);
  if (filter) {
    expect(error.message).toBe("The request is not valid.");
    expect(error.details).toEqual([{ path: filter, message: "Invalid filter value" }]);
  }
}

const readIds = async (response: Promise<Response>, schema: Parser<{ items: { id: string }[] }>) =>
  (await read(response, schema)).map((row) => row.id);

function addRiversideRows() {
  const [trip] = ofTenant(mockDb.transportTrips, rv);
  const [scan] = ofTenant(mockDb.boardingScans, rv);
  const [alert] = ofTenant(mockDb.delayAlerts, rv);
  const [suggestion] = ofTenant(mockDb.routeSuggestions, rv);
  const unlinked = mockDb.stopAssignments.find((row) => row.id === STOP_ASSIGNMENT.third.rv)!;
  const otherTrip = {
    ...trip!,
    id: "m52tp-rv-other",
    routeId: ROUTE.outbound.rv,
    date: "2026-12-17",
    status: "scheduled",
    startedAt: null,
    delayMinutes: null,
  } as const;
  mockDb.transportTrips.unshift(otherTrip);
  mockDb.boardingScans.push({
    ...scan!,
    id: "m52bs-rv-unlinked",
    learnerId: unlinked.learnerId,
    stopId: unlinked.stopId,
    clientId: "52bc000f-ed4a-4af1-8ab1-6c4a5b6c7d8e",
    at: "2026-12-18T07:38:00Z",
  });
  mockDb.delayAlerts.push({
    ...alert!,
    id: "m52dl-rv-other",
    tripId: otherTrip.id,
    sentAt: "2026-12-18T10:00:00Z",
  });
  mockDb.routeSuggestions.push({
    ...suggestion!,
    id: "m52sg-rv-new",
    kind: "reorder_stops",
    decision: "pending",
    decidedAt: null,
    decidedByStaffProfileId: null,
    createdAt: "2026-12-18T10:00:00Z",
  });
  return { otherTrip, scan: scan! };
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  vi.useRealTimers();
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M52 read handlers", () => {
  it.each(ADMINS)("serves all endpoints to the admin of %s", async (tenant, admin) => {
    enableTransport(tenant);
    const load = <T>(path: string, schema: Parser<{ items: T[] }>) =>
      read(get(path, admin, tenant), schema);
    const rows = <T extends { tenantId: string }>(items: readonly T[]) => ofTenant(items, tenant);
    expect(await load("/transport-routes", RoutePage)).toEqual(rows(mockDb.transportRoutes));
    expect(await load("/vehicles", VehiclePage)).toEqual(rows(mockDb.vehicles));
    expect(await load("/transport-trips", TripPage)).toEqual(rows(mockDb.transportTrips));
    mockDb.vehiclePositions.reverse();
    for (const trip of rows(mockDb.transportTrips)) {
      expect(await load(positions(trip.id), PositionPage)).toEqual(
        mockDb.vehiclePositions
          .filter((row) => row.tripId === trip.id)
          .sort((a, b) => a.at.localeCompare(b.at)),
      );
    }
    expect(await load("/stop-assignments", StopPage)).toEqual(rows(mockDb.stopAssignments));
    expect(await load("/boarding-scans", ScanPage)).toEqual(
      rows(mockDb.boardingScans).sort((a, b) => b.at.localeCompare(a.at)),
    );
    expect(await load("/delay-alerts", AlertPage)).toEqual(rows(mockDb.delayAlerts));
    expect(await load("/driver-assignments", DriverPage)).toEqual(rows(mockDb.driverAssignments));
    expect(await load("/route-suggestions", SuggestionPage)).toEqual(rows(mockDb.routeSuggestions));
  });

  it("filters the catalog and hides inactive records from non-managers", async () => {
    const route = mockDb.transportRoutes.find((row) => row.id === ROUTE.outbound.rv)!;
    const vehicle = mockDb.vehicles.find((row) => row.id === VEHICLE.minibus.rv)!;
    route.active = vehicle.active = false;
    mockDb.transportRoutes.reverse();
    mockDb.vehicles.reverse();
    const routes = get("/transport-routes");
    expect(await readIds(routes, RoutePage)).toEqual([ROUTE.inbound.rv, route.id]);
    expect(await readIds(get("/vehicles"), VehiclePage)).toEqual([VEHICLE.bus.rv, vehicle.id]);
    for (const filter of ["direction=from_campus", "active=false"]) {
      expect(await readIds(get(`/transport-routes?${filter}`), RoutePage)).toEqual([route.id]);
    }
    const otherCampus = `/transport-routes?campusId=${CAMPUS.littleSteps}`;
    expect(await readIds(get(otherCampus), RoutePage)).toEqual([]);
    expect(await readIds(get("/vehicles?active=false"), VehiclePage)).toEqual([vehicle.id]);
    for (const user of [USER.rvGrace, USER.rvTom]) {
      expect(await readIds(get("/transport-routes", user), RoutePage)).toEqual([ROUTE.inbound.rv]);
      expect(await readIds(get("/vehicles", user), VehiclePage)).toEqual([VEHICLE.bus.rv]);
    }
  });

  it("filters and orders trips, assignments, scans, alerts and suggestions", async () => {
    const { otherTrip, scan } = addRiversideRows();
    expect(await readIds(get("/transport-trips"), TripPage)).toEqual([TRIP.rv, otherTrip.id]);
    for (const filter of [`routeId=${ROUTE.inbound.rv}`, "status=running", "date=2026-12-18"]) {
      expect(await readIds(get(`/transport-trips?${filter}`), TripPage)).toEqual([TRIP.rv]);
    }
    const learner = `learnerId=${scan.learnerId}`;
    expect(await readIds(get(`/stop-assignments?${learner}`), StopPage)).toEqual([
      STOP_ASSIGNMENT.first.rv,
    ]);
    const former = mockDb.stopAssignments.find((row) => row.id === STOP_ASSIGNMENT.first.rv)!;
    mockDb.stopAssignments.unshift({
      ...former,
      id: "a-former",
      validFrom: "2026-06-01",
      validTo: "2026-06-30",
    });
    expect(await readIds(get(`/stop-assignments?${learner}`), StopPage)).toEqual([
      STOP_ASSIGNMENT.first.rv,
      "a-former",
    ]);
    const otherRoute = get(`/stop-assignments?routeId=${otherTrip.routeId}`);
    expect(await readIds(otherRoute, StopPage)).toEqual([]);
    expect(await readIds(get("/boarding-scans"), ScanPage)).toEqual(["m52bs-rv-unlinked", scan.id]);
    expect(await readIds(get(`/boarding-scans?${learner}`), ScanPage)).toEqual([scan.id]);
    expect(await readIds(get(`/boarding-scans?tripId=${otherTrip.id}`), ScanPage)).toEqual([]);
    expect(await readIds(get("/delay-alerts"), AlertPage)).toEqual([
      "m52dl-rv-other",
      DELAY_ALERT.rvTraffic,
    ]);
    expect(await readIds(get(`/delay-alerts?tripId=${TRIP.rv}`), AlertPage)).toEqual([
      DELAY_ALERT.rvTraffic,
    ]);
    enableTransport(TENANT.apex);
    const path = `/driver-assignments?vehicleId=${VEHICLE.bus.ax}`;
    expect(await readIds(get(path, USER.axKarthik, TENANT.apex), DriverPage)).toEqual([
      DRIVER_ASSIGNMENT.bus.ax,
    ]);
    const suggestions = await readIds(get("/route-suggestions"), SuggestionPage);
    expect(suggestions).toEqual(["m52sg-rv-new", ROUTE_SUGGESTION.rvAccepted]);
    for (const filter of ["kind=delay_prediction", "decision=accepted"]) {
      const matching = get(`/route-suggestions?${filter}`);
      expect(await readIds(matching, SuggestionPage)).toEqual([ROUTE_SUGGESTION.rvAccepted]);
    }
  });

  it("scopes guardian travel records by learner and route validity", async () => {
    const { otherTrip } = addRiversideRows();
    const guardian = (path: string) => get(path, USER.rvGrace);
    expect(await readIds(guardian("/stop-assignments"), StopPage)).toEqual([
      STOP_ASSIGNMENT.first.rv,
      STOP_ASSIGNMENT.second.rv,
    ]);
    expect(await readIds(guardian("/boarding-scans"), ScanPage)).toEqual([BOARDING_SCAN.rvBoarded]);
    expect(await readIds(guardian("/delay-alerts"), AlertPage)).toEqual([DELAY_ALERT.rvTraffic]);
    await expectError(guardian(positions(otherTrip.id)), 404, "not_found");
    const assigned = mockDb.stopAssignments.find((row) => row.id === STOP_ASSIGNMENT.first.rv)!;
    assigned.routeId = otherTrip.routeId;
    assigned.stopId = ROUTE_STOP.outboundFirst.rv;
    assigned.validFrom = assigned.validTo = "2027-06-03";
    vi.useFakeTimers({ toFake: ["Date"] });
    const alerts = () => readIds(guardian(`/delay-alerts?tripId=${otherTrip.id}`), AlertPage);
    vi.setSystemTime(new Date("2027-06-01T12:00:00Z"));
    expect(await alerts()).toEqual([]);
    vi.setSystemTime(new Date("2027-06-02T23:00:00Z"));
    expect(await alerts()).toEqual(["m52dl-rv-other"]);
    vi.setSystemTime(new Date("2027-06-03T23:00:00Z"));
    expect(await alerts()).toEqual([]);
  });

  it("allows a custom boarding role to see all tenant scans", async () => {
    addRiversideRows();
    const teacher = mockDb.roles.find((row) => row.id === roleId(rv, "teacher"))!;
    const assignment = mockDb.roleAssignments.find(
      (row) => row.userId === USER.rvTom && row.roleId === teacher.id,
    )!;
    const crewId = "role-test-transport-crew";
    const permissions = ["m52.transport.read", "m52.boarding.record"];
    mockDb.roles.push({ ...teacher, id: crewId, permissions });
    assignment.roleId = crewId;
    const scans = await readIds(get("/boarding-scans", USER.rvTom), ScanPage);
    expect(scans).toEqual(["m52bs-rv-unlinked", BOARDING_SCAN.rvBoarded]);
  });

  it("limits unlinked teachers to the catalog and protects manager routes", async () => {
    const teacher = (path: string) => get(path, USER.rvTom);
    expect(await read(teacher("/transport-routes"), RoutePage)).toHaveLength(2);
    expect(await read(teacher("/vehicles"), VehiclePage)).toHaveLength(2);
    expect(await readIds(teacher("/transport-trips"), TripPage)).toEqual([TRIP.rv]);
    expect(await read(teacher("/stop-assignments"), StopPage)).toEqual([]);
    expect(await read(teacher("/boarding-scans"), ScanPage)).toEqual([]);
    expect(await read(teacher("/delay-alerts"), AlertPage)).toEqual([]);
    await expectError(teacher(positions(TRIP.rv)), 404, "not_found");
    for (const user of [USER.rvGrace, USER.rvTom]) {
      await expectError(get("/driver-assignments", user), 403, "forbidden");
      await expectError(get("/route-suggestions", user), 403, "forbidden");
    }
  });

  it("checks permissions and entitlements and hides another tenant's trip", async () => {
    await expectError(get(positions(TRIP.hm)), 404, "not_found");
    const teacher = mockDb.roles.find((row) => row.id === roleId(rv, "teacher"))!;
    teacher.permissions = [];
    const paths = ["/transport-routes", positions(TRIP.rv), "/route-suggestions"];
    for (const path of paths) await expectError(get(path, USER.rvTom), 403, "forbidden");
    mockDb.entitlements = mockDb.entitlements.filter(
      (row) => row.tenantId !== rv || row.moduleId !== "M52",
    );
    for (const path of paths) await expectError(get(path), 403, "module_disabled");
  });

  it.each([
    ["/transport-routes", "campusId", ""],
    ["/transport-routes", "direction", "Hill Park stop"],
    ["/vehicles", "active", "DEMO RV 01"],
    ["/transport-trips", "status", "unknown"],
    ["/transport-trips", "date", "2026-02-30"],
    ["/route-suggestions", "decision", "53.833,-1.589"],
  ])("rejects invalid filter %s %s without echoing it", async (path, filter, value) => {
    const response = get(`${path}?${filter}=${encodeURIComponent(value)}`);
    await expectError(response, 400, "invalid_request", filter);
  });
});
