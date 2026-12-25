import { BusManifestSchema, BusDutySchema } from "@nexus/contracts";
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
it("shows only staff their transfer manifest", async () => {
  const tenant = TENANT.riverside;
  const trip = mockDb.transportTrips.find((x) => x.tenantId === tenant)!;
  trip.date = tenantDate(tenant);
  trip.status = "scheduled";
  const headers = { [MOCK_HEADER.tenant]: tenant, [MOCK_HEADER.user]: USER.rvHelen };
  const base = "http://localhost/api/v1/";
  const url = base + "transport-trips/" + trip.id + "/duty";
  const duties = async () =>
    (await (await fetch(base + "bus-duties", { headers })).json()) as { total: number };
  const assign = (takerId: string | null) =>
    fetch(url, {
      method: "POST",
      headers: { ...headers, "Idempotency-Key": crypto.randomUUID() },
      body: JSON.stringify({ takerId, backupId: null }),
    });
  const options = BusDutySchema.parse(await (await fetch(url, { headers })).json());
  const id = options.candidates.find((c) =>
    mockDb.roleProfiles.some(
      (p) =>
        p.id === c.id && p.personId === mockDb.users.find((u) => u.id === USER.rvHelen)?.personId,
    ),
  )!.id;
  expect((await duties()).total).toBe(0);
  expect((await assign(id)).status).toBe(200);
  trip.status = "running";
  const path = base + "transport-trips/" + trip.id + "/transfer";
  const res = await fetch(path, { headers });
  expect(BusManifestSchema.parse(await res.json()).choices).toEqual([]);
  expect(
    (await fetch(path, { headers: { ...headers, [MOCK_HEADER.user]: USER.rvGrace } })).status,
  ).toBe(403);
});
