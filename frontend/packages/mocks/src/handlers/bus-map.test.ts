import { LiveBusSchema, pageSchema, type TransportTrip } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import { MOCK_HEADER, tenantDate } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, USER } from "../fixtures";
import { server } from "../node";

const tenant = TENANT.riverside;
let trip: TransportTrip;
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterAll(() => server.close());
beforeEach(() => {
  trip = mockDb.transportTrips.find((x) => x.tenantId === tenant && x.status === "running")!;
  Object.assign(trip, {
    date: tenantDate(tenant),
    startedAt: new Date(Date.now() - 600_000).toISOString(),
  });
  mockDb.vehiclePositions
    .filter((p) => p.tripId === trip.id)
    .slice(0, 2)
    .forEach((p, index) => {
      p.at = new Date(Date.now() - (2 - index) * 30_000).toISOString();
    });
  const extra = mockDb.vehiclePositions.filter((p) => p.tripId === trip.id)[2]!;
  mockDb.vehiclePositions.splice(mockDb.vehiclePositions.indexOf(extra), 1);
});
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
const call = (path: string, user: string) =>
  fetch("http://localhost/api/v1/" + path, {
    headers: { [MOCK_HEADER.tenant]: tenant, [MOCK_HEADER.user]: user },
  });
const buses = async (user: string) =>
  pageSchema(LiveBusSchema).parse(await (await call("bus-map", user)).json()).items;
const positions = async (user: string) =>
  (await call(`transport-trips/${trip.id}/positions`, user)).status;

it("gives the office every stop and a family only its own, while the trip runs", async () => {
  const [office] = await buses(USER.rvHelen);
  expect(office?.stops.map((stop) => stop.passed)).toEqual([true, true, false]);
  expect(office?.silent).toBe(false);
  const [family] = await buses(USER.rvGrace);
  expect(family?.stops).toHaveLength(2);
  expect(await positions(USER.rvGrace)).toBe(200);
  expect(await buses(USER.rvTom)).toEqual([]);

  Object.assign(trip, { status: "completed", endedAt: new Date().toISOString() });
  expect(await buses(USER.rvGrace)).toEqual([]);
  expect(await positions(USER.rvGrace)).toBe(404);
  expect(await positions(USER.rvHelen)).toBe(200);
});

it("hides the bus after a court restriction and gives no arrival time for a silent bus", async () => {
  for (const p of mockDb.vehiclePositions.filter((x) => x.tripId === trip.id))
    p.at = new Date(Date.parse(p.at) - 300_000).toISOString();
  const [silent] = await buses(USER.rvGrace);
  expect(silent?.silent).toBe(true);
  expect(silent?.stops.every((stop) => stop.arrival === null)).toBe(true);
  const person = mockDb.users.find((u) => u.id === USER.rvGrace)!.personId;
  for (const link of mockDb.guardianRelationships)
    if (link.guardianPersonId === person) link.pickupRight = "court_restricted";
  expect(await buses(USER.rvGrace)).toEqual([]);
  expect(await positions(USER.rvGrace)).toBe(404);
});
