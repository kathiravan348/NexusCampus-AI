import {
  DriverAssignmentSchema,
  RouteSuggestionSchema,
  StopAssignmentSchema,
  TransportRouteSchema,
  VehicleSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, USER } from "../fixtures";
import { server } from "../node";

const tenant = TENANT.riverside;
const route = () => mockDb.transportRoutes.find((row) => row.tenantId === tenant)!;
const vehicle = () => mockDb.vehicles.find((row) => row.tenantId === tenant)!;
const assignment = () => mockDb.stopAssignments.find((row) => row.tenantId === tenant)!;

function write(
  path: string,
  body: unknown,
  method = "POST",
  user: string = USER.rvHelen,
  key: string = crypto.randomUUID(),
) {
  return fetch(`http://localhost/api/v1${path}`, {
    method,
    headers: {
      [MOCK_HEADER.tenant]: tenant,
      [MOCK_HEADER.user]: user,
      "Content-Type": "application/json",
      "Idempotency-Key": key,
    },
    body: JSON.stringify(body),
  });
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  vi.useRealTimers();
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

it("creates, updates and replays catalog writes, preserving used stops", async () => {
  const { id, tenantId, ...base } = route();
  const body = { ...base, code: "NEW-52" };
  const key: string = crypto.randomUUID();
  const auditBefore = mockDb.auditEvents.length;
  const results = await Promise.all([
    write("/transport-routes", body, "POST", USER.rvHelen, key),
    write("/transport-routes", body, "POST", USER.rvHelen, key),
  ]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 201]);
  const created = TransportRouteSchema.parse(await results[0]!.json());
  expect(TransportRouteSchema.parse(await results[1]!.json())).toEqual(created);
  expect(created.tenantId).toBe(tenantId);
  expect(mockDb.auditEvents.length).toBe(auditBefore + 1);
  expect((await write("/transport-routes", body)).status).toBe(409);
  expect(
    (await write(`/transport-routes/${created.id}`, { ...body, active: false }, "PATCH")).status,
  ).toBe(200);
  const used = assignment();
  const usedRoute = mockDb.transportRoutes.find((row) => row.id === used.routeId)!;
  const { id: usedId, tenantId: usedTenant, ...usedBody } = usedRoute;
  expect(usedTenant).toBe(tenant);
  const stops = usedBody.stops.filter((stop) => stop.id !== used.stopId);
  if (stops.length === 1) stops.push({ ...stops[0]!, id: "new-stop", order: 60 });
  expect((await write(`/transport-routes/${usedId}`, { ...usedBody, stops }, "PATCH")).status).toBe(
    409,
  );
  expect(id).not.toBe(created.id);
  const event = mockDb.auditEvents[auditBefore]!;
  expect(event.moduleId).toBe("M52");
  expect(event.action).toBe("m52.transport.manage");
  expect(event.changes).toEqual(Object.keys(created).map((field) => ({ field, sensitive: false })));
});

it("creates vehicles and validates driver assignments", async () => {
  const { id, tenantId, ...base } = vehicle();
  const body = { ...base, plate: "TEST 52" };
  const response = await write("/vehicles", body);
  expect(response.status).toBe(201);
  const created = VehicleSchema.parse(await response.json());
  expect(created.tenantId).toBe(tenantId);
  expect(created.id).not.toBe(id);
  expect((await write("/vehicles", body)).status).toBe(409);
  expect((await write(`/vehicles/${created.id}`, { ...body, active: false }, "PATCH")).status).toBe(
    200,
  );
  const crew = mockDb.driverAssignments.find((row) => row.tenantId === tenant)!;
  const input = {
    vehicleId: created.id,
    driverStaffProfileId: crew.driverStaffProfileId,
    attendantStaffProfileId: crew.attendantStaffProfileId,
    validFrom: crew.validFrom,
    validTo: null,
  };
  const result = await write("/driver-assignments", input);
  expect(result.status).toBe(201);
  expect(DriverAssignmentSchema.parse(await result.json()).vehicleId).toBe(created.id);
  expect(
    (
      await write("/driver-assignments", {
        ...input,
        attendantStaffProfileId: input.driverStaffProfileId,
      })
    ).status,
  ).toBe(422);
});

it("assigns a learner once and ends an open stop assignment", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-19T12:00:00Z"));
  const old = assignment();
  const { id, tenantId, createdAt, ...body } = old;
  expect((await write("/stop-assignments", body)).status).toBe(409);
  expect((await write(`/stop-assignments/${id}/end`, undefined)).status).toBe(200);
  const response = await write("/stop-assignments", { ...body, validFrom: "2026-12-20" });
  expect(response.status).toBe(201);
  const created = StopAssignmentSchema.parse(await response.json());
  expect(created.tenantId).toBe(tenantId);
  expect(created.createdAt).not.toBe(createdAt);
  expect((await write("/stop-assignments", body)).status).toBe(409);
  expect((await write(`/stop-assignments/${id}/end`, undefined)).status).toBe(409);
});

it("records a suggestion decision once without changing routes", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-19T12:00:00Z"));
  const suggestion = mockDb.routeSuggestions.find((row) => row.tenantId === tenant)!;
  suggestion.decision = "pending";
  suggestion.decidedAt = suggestion.decidedByStaffProfileId = null;
  const before = structuredClone(mockDb.transportRoutes);
  const path = `/route-suggestions/${suggestion.id}/decide`;
  const response = await write(path, { decision: "accepted" });
  expect(response.status).toBe(200);
  expect(RouteSuggestionSchema.parse(await response.json()).decidedByStaffProfileId).toBeTruthy();
  expect(mockDb.transportRoutes).toEqual(before);
  expect((await write(path, { decision: "edited" })).status).toBe(409);
});

it("denies all writes to guardians and teachers before parsing and checks entitlement", async () => {
  const paths = [
    ["/transport-routes", "POST"],
    ["/transport-routes/unknown", "PATCH"],
    ["/vehicles", "POST"],
    ["/vehicles/unknown", "PATCH"],
    ["/driver-assignments", "POST"],
    ["/stop-assignments", "POST"],
    ["/stop-assignments/unknown/end", "POST"],
    ["/route-suggestions/unknown/decide", "POST"],
    ["/transport-trips/unknown/status", "POST"],
    ["/boarding-scans", "POST"],
    ["/delay-alerts", "POST"],
  ] as const;
  for (const user of [USER.rvGrace, USER.rvTom]) {
    for (const [path, method] of paths) {
      expect((await write(path, {}, method, user)).status).toBe(403);
    }
  }
  for (const profile of mockDb.roleProfiles) {
    if (profile.tenantId === tenant && profile.kind === "staff") profile.effectiveTo = "2000-01-01";
  }
  expect((await write("/transport-routes", {})).status).toBe(403);
  mockDb.entitlements = mockDb.entitlements.filter(
    (row) => row.tenantId !== tenant || row.moduleId !== "M52",
  );
  for (const [path, method] of paths) {
    expect((await write(path, {}, method)).status).toBe(403);
  }
});

it("requires an idempotency key and hides other tenants' references", async () => {
  const { id, tenantId, ...body } = route();
  expect(tenantId).toBe(tenant);
  expect((await write("/transport-routes", body, "POST", USER.rvHelen, "")).status).toBe(422);
  const other = mockDb.transportRoutes.find((row) => row.tenantId !== tenant)!;
  expect((await write(`/transport-routes/${other.id}`, body, "PATCH")).status).toBe(404);
  expect(
    (await write(`/transport-routes/${id}`, { ...body, campusId: other.campusId }, "PATCH")).status,
  ).toBe(404);
});
