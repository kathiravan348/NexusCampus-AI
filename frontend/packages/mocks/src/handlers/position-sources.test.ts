import { PhoneOptionSchema, SourceStatusSchema, pageSchema } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { MOCK_HEADER, tenantDate } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, USER } from "../fixtures";
import { server } from "../node";
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterAll(() => server.close());
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
const tenant = TENANT.riverside;
const call = (path: string, body?: unknown, user: string = USER.rvHelen) =>
  fetch("http://localhost/api/v1/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      [MOCK_HEADER.tenant]: tenant,
      [MOCK_HEADER.user]: user,
      "Idempotency-Key": crypto.randomUUID(),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

it("takes a phone position only from the assigned driver of a running trip", async () => {
  const trip = mockDb.transportTrips.find((x) => x.tenantId === tenant)!;
  const person = mockDb.users.find((u) => u.id === USER.rvHelen)!.personId;
  const staff = mockDb.roleProfiles.find((p) => p.personId === person && p.kind === "staff")!;
  Object.assign(trip, {
    date: tenantDate(tenant),
    status: "running",
    startedAt: new Date(Date.now() - 60_000).toISOString(),
    endedAt: null,
  });
  const assignments = mockDb.driverAssignments.filter((a) => a.vehicleId === trip.vehicleId);
  for (const a of assignments) a.driverStaffProfileId = "someone-else";
  const ids = { vehicleId: trip.vehicleId, tripId: trip.id };
  const settings = { vehicleId: trip.vehicleId, main: "tracker", backup: "driver", silence: 60 };
  const saved = await call("position-sources", { ...settings, days: 5 });
  expect(SourceStatusSchema.parse(await saved.json()).backup).toBe("driver");
  const sample = () => ({
    ...ids,
    source: "driver",
    at: new Date().toISOString(),
    latitude: 1,
    longitude: 2,
    speedKph: null,
  });
  expect((await call("position-phones", sample())).status).toBe(404);

  mockDb.driverAssignments.push({
    ...assignments[0]!,
    id: "drv-test",
    vehicleId: trip.vehicleId,
    driverStaffProfileId: staff.id,
    validFrom: trip.date,
    validTo: null,
  });
  for (const a of assignments) a.validTo = "2020-01-01";
  const options = pageSchema(PhoneOptionSchema).parse(await (await call("position-phones")).json());
  expect(options.items.map((o) => o.source)).toEqual(["driver"]);
  expect((await call("position-phones", sample())).status).toBe(200);
  const status = await (await call("position-sources/" + trip.vehicleId)).json();
  expect(SourceStatusSchema.parse(status).active).toBe("driver");

  trip.status = "completed";
  expect((await call("position-phones", sample())).status).toBe(404);
});

it("hides one expired position and keeps settings from people without the right", async () => {
  const row = mockDb.vehiclePositions.find((p) =>
    mockDb.transportTrips.some((x) => x.id === p.tripId && x.tenantId === tenant),
  )!;
  const total = async () =>
    ((await (await call(`transport-trips/${row.tripId}/positions`)).json()) as { total: number })
      .total;
  const before = await total();
  const { tripId, vehicleId } = row;
  row.at = new Date(Date.now() - 2 * 86_400_000).toISOString();
  const expiry = { tripId, vehicleId, at: row.at, days: 1 };
  expect((await call("position-expiry", expiry, USER.rvGrace)).status).toBe(403);
  expect((await call("position-expiry", expiry)).status).toBe(200);
  expect(await total()).toBe(before - 1);
  expect((await call("position-expiry", expiry)).status).toBe(404);
});
