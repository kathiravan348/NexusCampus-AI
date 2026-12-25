import { BoardingScanSchema, DelayAlertSchema, TransportTripSchema } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, USER, roleId } from "../fixtures";
import { server } from "../node";

const tenant = TENANT.riverside;
const trip = () => mockDb.transportTrips.find((row) => row.tenantId === tenant)!;

function write(path: string, body: unknown, user: string = USER.rvHelen) {
  return fetch(`http://localhost/api/v1${path}`, {
    method: "POST",
    headers: {
      [MOCK_HEADER.tenant]: tenant,
      [MOCK_HEADER.user]: user,
      "Content-Type": "application/json",
      "Idempotency-Key": crypto.randomUUID(),
    },
    body: JSON.stringify(body),
  });
}

function allowBoarding() {
  const role = mockDb.roles.find((row) => row.id === roleId(tenant, "teacher"))!;
  role.permissions = ["m52.boarding.record"];
}

function scheduled() {
  const row = trip();
  row.status = "scheduled";
  row.startedAt = row.endedAt = row.delayMinutes = null;
  return row;
}

const tap = (action: string, more: object = {}) => ({
  action,
  at: new Date().toISOString(),
  clientId: crypto.randomUUID(),
  deviceId: "dev-1",
  ...more,
});

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

it("starts and ends a trip once with a delay", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-19T12:00:00Z"));
  const row = scheduled();
  const path = `/transport-trips/${row.id}/status`;
  const start = tap("start", { at: "2026-12-19T11:20:00Z" });
  const started = await write(path, start);
  expect(started.status).toBe(200);
  expect(TransportTripSchema.parse(await started.json()).startedAt).toBe("2026-12-19T11:20:00Z");
  expect((await write(path, tap("start"))).status).toBe(409);
  expect((await write(path, start)).status).toBe(200);
  expect((await write(path, { ...start, deviceId: "dev-other" })).status).toBe(409);
  const ended = await write(path, tap("end", { at: "2026-12-19T09:00:00Z", delayMinutes: 20 }));
  expect(ended.status).toBe(200);
  expect(TransportTripSchema.parse(await ended.json())).toMatchObject({
    status: "completed",
    delayMinutes: 20,
    endedAt: "2026-12-19T11:20:00Z",
  });
  expect((await write(path, { action: "cancel" })).status).toBe(409);
  scheduled();
  const cancelled = await write(path, { action: "cancel" });
  expect(cancelled.status).toBe(200);
  expect(TransportTripSchema.parse(await cancelled.json()).status).toBe("cancelled");
});

it("keeps the clock of a device within reason", async () => {
  const row = scheduled();
  const path = `/transport-trips/${row.id}/status`;
  const early = new Date(Date.parse(row.date) - 3 * 86_400_000).toISOString();
  expect((await write(path, tap("start", { at: early }))).status).toBe(422);
  const ahead = await write(path, tap("start", { at: "2999-01-01T00:00:00Z" }));
  const { startedAt } = TransportTripSchema.parse(await ahead.json());
  expect(Date.parse(startedAt!)).toBeLessThanOrEqual(Date.now());
});

it("appends one scan per client and device, with private errors and audit fields", async () => {
  allowBoarding();
  const row = trip();
  const assigned = mockDb.stopAssignments.find(
    (a) => a.tenantId === tenant && a.routeId === row.routeId,
  )!;
  const body = {
    tripId: row.id,
    learnerId: assigned.learnerId,
    stopId: assigned.stopId,
    event: "boarded",
    method: "card",
    at: "2026-12-18T07:30:00Z",
    clientId: crypto.randomUUID(),
    deviceId: "test-bus",
  };
  const scanCount = mockDb.boardingScans.length;
  const auditCount = mockDb.auditEvents.length;
  const scan = (payload: unknown) => write("/boarding-scans", payload, USER.rvTom);
  const response = await scan(body);
  expect(response.status).toBe(201);
  const stored = BoardingScanSchema.parse(await response.json());
  expect(stored.recordedByStaffProfileId).toBeTruthy();
  const replay = await scan(body);
  expect(replay.status).toBe(200);
  expect(BoardingScanSchema.parse(await replay.json())).toEqual(stored);
  expect((await scan({ ...body, deviceId: "other-device" })).status).toBe(409);
  const other = mockDb.learners.find(
    (learner) =>
      learner.tenantId === tenant &&
      !mockDb.stopAssignments.some(
        (a) => a.tenantId === tenant && a.routeId === row.routeId && a.learnerId === learner.id,
      ),
  )!;
  const unassigned = await scan({ ...body, clientId: crypto.randomUUID(), learnerId: other.id });
  expect(unassigned.status).toBe(409);
  expect(await unassigned.text()).not.toContain(other.id);
  const stop = mockDb.transportRoutes
    .find((route) => route.id === row.routeId)!
    .stops.find((item) => item.id === body.stopId)!;
  const logs = [
    vi.spyOn(console, "log").mockImplementation(() => undefined),
    vi.spyOn(console, "warn").mockImplementation(() => undefined),
    vi.spyOn(console, "error").mockImplementation(() => undefined),
  ];
  const invalid = await scan({
    ...body,
    clientId: crypto.randomUUID(),
    latitude: 53.833,
    event: stop.name,
  });
  expect(invalid.status).toBe(422);
  const error = await invalid.text();
  expect(error).not.toContain(body.learnerId);
  expect(error).not.toContain("53.833");
  expect(error).not.toContain(stop.name);
  const output = JSON.stringify(logs.flatMap((log) => log.mock.calls));
  for (const privateValue of [body.learnerId, stop.name, "53.833"]) {
    expect(output).not.toContain(privateValue);
  }
  scheduled();
  expect((await scan({ ...body, clientId: crypto.randomUUID() })).status).toBe(409);
  expect(mockDb.boardingScans.length).toBe(scanCount + 1);
  expect(mockDb.auditEvents.length).toBe(auditCount + 1);
  const audit = mockDb.auditEvents[auditCount]!;
  expect(audit.action).toBe("m52.boarding.record");
  expect(audit.changes).toEqual(Object.keys(stored).map((field) => ({ field, sensitive: false })));
  expect(JSON.stringify(audit)).not.toContain(body.learnerId);
  expect(JSON.stringify(audit)).not.toContain(body.stopId);
});

it("counts distinct linked guardians in a delay alert", async () => {
  const row = trip();
  const response = await write("/delay-alerts", {
    tripId: row.id,
    message: "Bus is delayed",
    delayMinutes: 15,
  });
  expect(response.status).toBe(201);
  const alert = DelayAlertSchema.parse(await response.json());
  const assigned = mockDb.stopAssignments.filter(
    (assignment) =>
      assignment.tenantId === tenant &&
      assignment.routeId === row.routeId &&
      assignment.validFrom <= row.date &&
      (assignment.validTo === null || assignment.validTo >= row.date),
  );
  const linked = mockDb.guardianRelationships.filter(
    (relationship) =>
      relationship.tenantId === tenant &&
      assigned.some((assignment) =>
        mockDb.learners.some(
          (learner) =>
            learner.id === assignment.learnerId &&
            learner.personId === relationship.learnerPersonId,
        ),
      ),
  );
  expect(linked.length).toBeGreaterThan(0);
  expect(alert.recipients).toBe(new Set(linked.map((link) => link.guardianPersonId)).size);
  mockDb.guardianRelationships.push({ ...linked[0]! });
  const repeated = await write("/delay-alerts", {
    tripId: row.id,
    message: "Bus is delayed",
    delayMinutes: 15,
  });
  expect(repeated.status).toBe(201);
  expect(DelayAlertSchema.parse(await repeated.json()).recipients).toBe(alert.recipients);
  expect([alert.delivered, alert.failed]).toEqual([alert.recipients, 0]);
  expect(alert).not.toHaveProperty("learnerId");
  expect(alert).not.toHaveProperty("guardianId");
});

it("schedules open days only and refuses duplicates", async () => {
  const route = mockDb.transportRoutes.find((x) => x.tenantId === tenant && x.active)!;
  const campus = mockDb.campuses.find((x) => x.id === route.campusId)!;
  const cal = mockDb.calendars.find((x) => x.institutionId === campus.institutionId)!;
  const driver = mockDb.roleProfiles.find(
    (x) =>
      x.institutionId === campus.institutionId &&
      x.kind === "staff" &&
      x.status === "active" &&
      (!x.campusId || x.campusId === campus.id),
  )!;
  const bus = mockDb.vehicles.find((x) => x.tenantId === tenant && x.active)!;
  const startsOn = cal.startsOn;
  cal.holidays = [];
  const body = {
    routeId: route.id,
    vehicleId: bus.id,
    driverStaffProfileId: driver.id,
    startsOn,
    endsOn: startsOn,
    replaceTripId: null,
  };
  expect((await write("/transport-trips", body)).status).toBe(201);
  expect((await write("/transport-trips", body)).status).toBe(409);
  cal.holidays = [{ date: startsOn, name: "Closed" }];
  expect(await (await write("/transport-trips", body)).json()).toMatchObject({
    skipped: 1,
    scheduled: 0,
  });
});
