import { JourneyExceptionsSchema, JourneyViewSchema } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, USER } from "../fixtures";
import { TRIP } from "../fixtures/ids-stage6-trips";
import { server } from "../node";

const tenant = TENANT.riverside;
const campId = TRIP.rv.camp; // confirmed, version 2, leader = rvDavid (GATE_STAFF.rv), staff = rvSarah (GATE_STAFF.rvLead)

function req(
  method: "GET" | "POST",
  path: string,
  user: string,
  body?: unknown,
  opts: { tenantId?: string; key?: string } = {},
) {
  return fetch(`http://localhost/api/v1${path}`, {
    method,
    headers: {
      [MOCK_HEADER.tenant]: opts.tenantId ?? tenant,
      [MOCK_HEADER.user]: user,
      "Content-Type": "application/json",
      ...(opts.key ? { "Idempotency-Key": opts.key } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

const samplePlan = (tripVersion = 2) => ({
  tripVersion,
  checkpoints: [
    {
      kind: "departure",
      name: "Leave school",
      place: "North gate",
      plannedAt: "2027-01-10T08:00:00Z",
    },
    { kind: "bus", name: "Board bus", place: "Bus bay", plannedAt: "2027-01-10T08:15:00Z" },
    { kind: "stop", name: "Rest stop", place: "Services", plannedAt: "2027-01-10T09:30:00Z" },
    {
      kind: "activity",
      name: "Camp arrival",
      place: "Lake camp",
      plannedAt: "2027-01-10T11:00:00Z",
    },
    {
      kind: "return",
      name: "Return to campus",
      place: "North gate",
      plannedAt: "2027-01-11T15:00:00Z",
    },
  ],
  helpers: [{ name: "Samira Patel", roleLabel: "Parent helper" }],
});

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M66 journey checkpoint handlers", () => {
  it("plans checkpoints, enforces departure clearance, leader-only exceptions and offline replay", async () => {
    // Guardian is denied on reads (404) and writes (403); other tenant gets 404.
    expect((await req("GET", `/trips/${campId}/journey`, USER.rvGrace)).status).toBe(404);
    expect(
      (
        await req("GET", `/trips/${campId}/journey`, USER.lsPriya, undefined, {
          tenantId: TENANT.littleSteps,
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await req("POST", `/trips/${campId}/journey/plan`, USER.rvGrace, samplePlan(2), {
          key: "k1",
        })
      ).status,
    ).toBe(403);

    // Reject stale version (409) and coordinates (422).
    expect(
      (
        await req("POST", `/trips/${campId}/journey/plan`, USER.rvHelen, samplePlan(1), {
          key: "k2",
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await req(
          "POST",
          `/trips/${campId}/journey/plan`,
          USER.rvHelen,
          { ...samplePlan(2), checkpoints: [{ ...samplePlan(2).checkpoints[0], lat: 51.5 }] },
          { key: "k3" },
        )
      ).status,
    ).toBe(422);

    // No departure count is planned yet, so the trip cannot start.
    const early = { action: "start" };
    expect(
      (await req("POST", `/trips/${campId}/status`, USER.rvHelen, early, { key: "k0" })).status,
    ).toBe(409);

    // Save plan for v2.
    const plannedRes = await req(
      "POST",
      `/trips/${campId}/journey/plan`,
      USER.rvHelen,
      samplePlan(2),
      {
        key: "k4",
      },
    );
    expect(plannedRes.status).toBe(200);
    const view = JourneyViewSchema.parse(await plannedRes.json());
    expect(view.checkpoints).toHaveLength(5);
    expect(view.participants).toHaveLength(4); // 1 learner, 2 staff, 1 helper
    const dep = view.checkpoints[0]!;
    expect(dep.expectedCount).toBe(4);
    expect(dep.missingCount).toBe(4);

    // Cannot start trip before departure checkpoint is cleared.
    expect(
      (
        await req(
          "POST",
          `/trips/${campId}/status`,
          USER.rvHelen,
          { action: "start" },
          { key: "k5" },
        )
      ).status,
    ).toBe(409);

    // Record mark + exact replay (201 -> 200) + mismatched device replay (409) + stale version (409).
    const now = new Date(Date.now() - 5000).toISOString();
    const learner = view.participants.find((p) => p.kind === "learner")!;
    const markBody = {
      tripId: campId,
      tripVersion: 2,
      checkpointId: dep.id,
      personKind: learner.kind,
      personRefId: learner.refId,
      status: "present" as const,
      recordedAt: now,
      clientId: crypto.randomUUID(),
      deviceId: "dev-1",
    };
    expect(
      (await req("POST", "/trip-journey-marks", USER.rvHelen, { ...markBody, tripVersion: 1 }))
        .status,
    ).toBe(409);
    const markRes = await req("POST", "/trip-journey-marks", USER.rvHelen, markBody);
    expect(markRes.status).toBe(201);
    expect((await req("POST", "/trip-journey-marks", USER.rvHelen, markBody)).status).toBe(200);
    expect(
      (await req("POST", "/trip-journey-marks", USER.rvHelen, { ...markBody, deviceId: "dev-2" }))
        .status,
    ).toBe(409);

    // Mark remaining staff + helper present, then mark learner missing.
    for (const p of view.participants.filter((x) => x.refId !== learner.refId)) {
      const r = await req("POST", "/trip-journey-marks", USER.rvHelen, {
        ...markBody,
        personKind: p.kind,
        personRefId: p.refId,
        clientId: crypto.randomUUID(),
      });
      expect(r.status).toBe(201);
    }
    const missRes = await req("POST", "/trip-journey-marks", USER.rvHelen, {
      ...markBody,
      status: "missing",
      recordedAt: new Date(Date.now() - 2000).toISOString(),
      clientId: crypto.randomUUID(),
    });
    expect(missRes.status).toBe(201);

    // Non-leader manager cannot grant a named exception (403); leader grants it with sealed reason.
    const trip = mockDb.trips.find((t) => t.id === campId)!;
    const leaderProfile = mockDb.roleProfiles.find((rp) => rp.id === trip.leaderStaffProfileId)!;
    const leaderUser = mockDb.users.find((u) => u.personId === leaderProfile.personId)!;
    const excBody = {
      tripId: campId,
      tripVersion: 2,
      checkpointId: dep.id,
      clearedAt: new Date(Date.now() - 1000).toISOString(),
      exceptedPeople: [{ kind: "learner" as const, refId: learner.refId }],
      reason: "Parent notified delay at gate",
      clientId: crypto.randomUUID(),
      deviceId: "dev-leader",
    };
    expect((await req("POST", "/trip-journey-clearances", USER.rvHelen, excBody)).status).toBe(403);
    const clearRes = await req("POST", "/trip-journey-clearances", leaderUser.id, excBody);
    expect(clearRes.status).toBe(201);
    const cleared = JourneyViewSchema.parse(await clearRes.json());
    expect(cleared.checkpoints[0]!.cleared).toBe(true);
    expect(cleared.checkpoints[0]!.clearance?.hasReason).toBe(true);

    // Audited exception read returns Cache-Control: no-store and reason text.
    const excRes = await req("GET", `/trips/${campId}/journey/exceptions`, leaderUser.id);
    expect(excRes.status).toBe(200);
    expect(excRes.headers.get("cache-control")).toBe("no-store");
    expect(JourneyExceptionsSchema.parse(await excRes.json()).items[0]?.reason).toBe(
      "Parent notified delay at gate",
    );

    // Trip can now start; the nights of the camp are covered in m66-readiness.test.ts.
    mockDb.tripVersions.find((v) => v.tripId === campId && v.version === 2)!.overnight = false;
    expect(
      (
        await req(
          "POST",
          `/trips/${campId}/status`,
          USER.rvHelen,
          { action: "start" },
          { key: "k6" },
        )
      ).status,
    ).toBe(200);
  });
});
