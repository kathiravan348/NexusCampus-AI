import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { MOCK_HEADER, tenantDate } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, USER } from "../fixtures";
import { server } from "../node";
import { leaders } from "./m52-daily";
import { dutyStaff } from "./m52-trip-writes";
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterAll(() => server.close());
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
it("stores a provisional mark without creating a staff scan", async () => {
  const tenant = TENANT.northbridge;
  const trip = mockDb.transportTrips.find((x) => x.tenantId === tenant)!;
  trip.date = tenantDate(tenant);
  trip.status = "running";
  trip.startedAt = new Date(Date.now() - 60000).toISOString();
  const headers = { [MOCK_HEADER.tenant]: tenant, [MOCK_HEADER.user]: USER.nbJordan };
  const base = "http://localhost/api/v1/";
  const lists = () => fetch(base + "bus-leader-lists", { headers });
  expect((await lists()).status).toBe(403);
  mockDb.roles.find((r) => r.id === "role-nb-learner")!.permissions = ["m52.leader.mark"];
  const user = mockDb.users.find((x) => x.id === USER.nbJordan)!;
  const learner = mockDb.learners.find((x) => x.personId === user.personId)!;
  const assignment = mockDb.stopAssignments.find((x) => x.learnerId === learner.id)!;
  trip.routeId = assignment.routeId;
  assignment.validFrom = trip.date;
  assignment.validTo = null;
  leaders.set(trip, { leaderId: learner.id, minimumAge: 10 });
  dutyStaff.set(trip, { takerId: "staff", backupId: null });
  const body = (await (await lists()).json()) as { items: { riders: unknown[] }[] };
  expect(Object.keys(body.items[0]!.riders[0] as object).sort()).toEqual([
    "events",
    "id",
    "name",
    "stop",
  ]);
  const count = mockDb.boardingScans.length;
  trip.id = "test-leader";
  const mark = await fetch(base + "bus-leader-marks", {
    method: "POST",
    headers,
    body: JSON.stringify({
      tripId: trip.id,
      riderId: learner.id,
      event: "boarded",
      at: new Date().toISOString(),
      clientId: crypto.randomUUID(),
    }),
  });
  expect(mark.status).toBe(200);
  expect(mockDb.boardingScans.length).toBe(count);
});
