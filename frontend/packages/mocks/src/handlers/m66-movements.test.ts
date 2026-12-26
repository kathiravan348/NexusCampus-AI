import { describe, expect, it, afterEach, beforeAll, afterAll } from "vitest";
import { setupServer } from "msw/node";
import { handlers } from "./index";
import { journeyStore } from "./m66-journey-store";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, USER } from "../fixtures";
import { LEARNER } from "../fixtures/ids-stage3";
import { TRIP } from "../fixtures/ids-stage6-trips";
import { GATE_STAFF } from "../fixtures/visitors-gate";

const server = setupServer(...handlers);
const BASE = "http://localhost/api/v1";

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

async function req(
  path: string,
  user: string,
  opts: { method?: string; body?: unknown; key?: string } = {},
) {
  const headers: Record<string, string> = {
    [MOCK_HEADER.tenant]: TENANT.riverside,
    [MOCK_HEADER.user]: user,
  };
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  if (opts.key) headers["Idempotency-Key"] = opts.key;
  return fetch(`${BASE}${path}`, {
    method: opts.method ?? "GET",
    headers,
    ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
  });
}

describe("m66-movements MSW handlers", () => {
  it("tracks movements, collector checks, missing-case replay and family isolation", async () => {
    const admin = USER.rvHelen;
    const guardianRp = mockDb.roleProfiles.find(
      (rp) => rp.tenantId === TENANT.riverside && rp.kind === "guardian",
    )!;
    const guardian = mockDb.users.find(
      (u) => u.tenantId === TENANT.riverside && u.personId === guardianRp.personId,
    )!.id;
    const trip = mockDb.trips.find((t) => t.id === TRIP.rv.museum)!;
    trip.status = "confirmed";

    const planRes = await req(`/trips/${trip.id}/journey/plan`, admin, {
      method: "POST",
      key: "plan-1",
      body: {
        tripVersion: trip.currentVersion,
        checkpoints: [
          { kind: "departure", name: "Gate", place: "Campus", plannedAt: null },
          { kind: "stop", name: "Museum", place: "Gallery", plannedAt: null },
        ],
        helpers: [],
      },
    });
    expect(planRes.status).toBe(200);
    trip.status = "running";
    const plan = (await planRes.json()) as { checkpoints: { id: string; expectedCount: number }[] };
    const [cpDep, cpStop] = plan.checkpoints;

    // Families cannot read movements/cases (404).
    const famRes = await req(`/trips/${trip.id}/movements`, guardian);
    expect(famRes.status).toBe(404);

    // Hospital removes learner and accompanying staff member from later counts.
    const hosp = await req("/trip-movements", admin, {
      method: "POST",
      key: "m-hosp",
      body: {
        tripId: trip.id,
        tripVersion: trip.currentVersion,
        checkpointId: cpStop!.id,
        personKind: "learner",
        personRefId: LEARNER.rvOliver,
        kind: "hospital",
        accompanyingStaffProfileId: GATE_STAFF.rv,
        recordedAt: "2026-12-12T10:15:00Z",
        clientId: "11111111-1111-4111-8111-111111111111",
        deviceId: "dev-rv-1",
      },
    });
    expect(hosp.status).toBe(201);
    const jv = (await (await req(`/trips/${trip.id}/journey`, admin)).json()) as {
      checkpoints: { expectedCount: number }[];
    };
    expect(jv.checkpoints[0]!.expectedCount).toBe(cpDep!.expectedCount);
    expect(jv.checkpoints[1]!.expectedCount).toBe(cpStop!.expectedCount - 2);

    // Short count offline replay creates one missing case, not two.
    const shortMark = {
      tripId: trip.id,
      tripVersion: trip.currentVersion,
      checkpointId: cpStop!.id,
      personKind: "learner",
      personRefId: LEARNER.rvLeo,
      status: "missing",
      recordedAt: "2026-12-12T10:20:00Z",
      clientId: "22222222-2222-4222-8222-222222222222",
      deviceId: "dev-rv-1",
    };
    expect(
      (await req("/trip-journey-marks", admin, { method: "POST", body: shortMark })).status,
    ).toBe(201);
    expect(
      (await req("/trip-journey-marks", admin, { method: "POST", body: shortMark })).status,
    ).toBe(200);
    const mv = (await (await req(`/trips/${trip.id}/movements`, admin)).json()) as {
      missingCases: { id: string }[];
    };
    expect(mv.missingCases).toHaveLength(1);

    // Once the departure is cleared, a counted learner can no longer be put down as not travelling.
    const base = { tripId: trip.id, tripVersion: trip.currentVersion, deviceId: "dev-rv-1" };
    const present = {
      ...base,
      checkpointId: cpDep!.id,
      personKind: "learner",
      personRefId: LEARNER.rvLeo,
      recordedAt: "2026-12-12T09:00:00Z",
    };
    await req("/trip-journey-marks", admin, {
      method: "POST",
      body: { ...present, status: "present", clientId: "33333333-3333-4333-8333-333333333333" },
    });
    const left = {
      ...present,
      kind: "not_travelling",
      clientId: "44444444-4444-4444-8444-444444444444",
    };
    journeyStore().clearances.push({
      id: "clear-1",
      tenantId: TENANT.riverside,
      tripId: trip.id,
      tripVersion: trip.currentVersion,
      checkpointId: cpDep!.id,
      clearedByStaffProfileId: GATE_STAFF.rv,
      clearedAt: "2026-12-12T09:05:00Z",
      exceptedPeople: [],
      reason: null,
      clientId: "55555555-5555-4555-8555-555555555555",
      deviceId: "dev-rv-1",
    });
    expect((await req("/trip-movements", admin, { method: "POST", body: left })).status).toBe(409);
  });
});
