import {
  LiveBusSchema,
  pageSchema,
  TransportRouteSchema,
  TransportTripSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { MOCK_HEADER } from "./context";
import { mockDb, resetMockDb } from "./db";
import { startDemoBus } from "./demoBus";
import { TENANT, USER } from "./fixtures";
import { server } from "./node";

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterAll(() => server.close());
afterEach(() => {
  vi.useRealTimers();
  resetMockDb();
});
const buses = async (tenant: string, user: string) => {
  const answer = await fetch("http://localhost/api/v1/bus-map", {
    headers: { [MOCK_HEADER.tenant]: tenant, [MOCK_HEADER.user]: user },
  });
  return pageSchema(LiveBusSchema).parse(await answer.json()).items;
};

it("puts a moving bus on the road that ends in silence", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-26T16:00:00Z") });
  startDemoBus();
  for (const row of mockDb.transportRoutes) TransportRouteSchema.parse(row);
  for (const row of mockDb.transportTrips) TransportTripSchema.parse(row);
  const [early] = await buses(TENANT.riverside, USER.rvHelen);
  expect(early?.stops.map((stop) => stop.passed)).toEqual([true, false, false]);
  expect(early).toMatchObject({ silent: false, late: false });
  expect((await buses(TENANT.riverside, USER.rvGrace))[0]?.stops).toHaveLength(2);
  vi.setSystemTime(new Date("2026-12-26T16:05:00Z"));
  const [later] = await buses(TENANT.riverside, USER.rvHelen);
  expect(later?.stops.map((stop) => stop.passed)).toEqual([true, true, false]);
  expect(later?.latitude).not.toBe(early?.latitude);
  vi.setSystemTime(new Date("2026-12-26T16:20:00Z"));
  expect((await buses(TENANT.riverside, USER.rvHelen))[0]?.silent).toBe(true);
});
