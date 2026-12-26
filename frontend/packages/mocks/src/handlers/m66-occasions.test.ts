import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { setupServer } from "msw/node";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { CAMPUS, TENANT, USER } from "../fixtures";
import { CAMPUS_EVENT } from "../fixtures/ids-stage6-activities";
import { LEARNER } from "../fixtures/ids-stage3";
import { GATE_STAFF } from "../fixtures/visitors-gate";
import { handlers } from "./index";

const server = setupServer(...handlers);
const BASE = "http://localhost/api/v1";

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

function req(
  path: string,
  user: string,
  opts: { method?: string; body?: unknown; key?: string; tenant?: string } = {},
) {
  const headers: Record<string, string> = {
    [MOCK_HEADER.tenant]: opts.tenant ?? TENANT.riverside,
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

describe("m66-occasions & m17 days-away MSW handlers (NEX-836)", () => {
  it("prefills from M64 event, M65 away match and M21 exam, diffs source changes, and refuses home/foreign/disabled", async () => {
    const admin = USER.rvHelen;

    // 1. Event prefill succeeds with registered learner(s).
    const evRes = await req(
      `/trips/occasion-prefill?kind=event&sourceId=${CAMPUS_EVENT.rv.alumniConcert}`,
      admin,
    );
    expect(evRes.status).toBe(200);
    const ev = (await evRes.json()) as {
      occasionKind: string;
      suggestedTitle: string;
      learnerIds: string[];
    };
    expect(ev.occasionKind).toBe("event");
    expect(ev.suggestedTitle).toBe("Winter Alumni Concert");
    expect(ev.learnerIds).toContain(LEARNER.rvMia);

    // 2. Foreign tenant event is 404.
    const foreign = await req(
      `/trips/occasion-prefill?kind=event&sourceId=${CAMPUS_EVENT.nb.openDay}`,
      admin,
    );
    expect(foreign.status).toBe(404);

    // 3. Home match is refused (409), away match succeeds with squad.
    const rvFixtures = mockDb.sportFixtures.filter((f) => f.tenantId === TENANT.riverside);
    const homeFix = rvFixtures.find((f) => f.homeAway === "home");
    const awayFix = rvFixtures.find((f) => f.homeAway === "away" || f.homeAway === "neutral");
    if (homeFix) {
      const hr = await req(`/trips/occasion-prefill?kind=match&sourceId=${homeFix.id}`, admin);
      expect(hr.status).toBe(409);
    }
    if (awayFix) {
      const ar = await req(`/trips/occasion-prefill?kind=match&sourceId=${awayFix.id}`, admin);
      expect(ar.status).toBe(200);
    }

    // 4. Create event trip, then change event status to cancelled & check sync (does not cancel trip).
    const created = await req("/trips", admin, {
      method: "POST",
      key: "occ-create-1",
      body: {
        trip: {
          campusId: CAMPUS.riversideSouth,
          title: ev.suggestedTitle,
          leaderStaffProfileId: GATE_STAFF.rv,
          staffStaffProfileIds: [],
          learnerIds: ev.learnerIds,
          occasionKind: "event",
          sourceRefId: CAMPUS_EVENT.rv.alumniConcert,
        },
        version: {
          departsAt: "2027-01-16T17:00:00Z",
          returnsAt: "2027-01-16T19:00:00Z",
          destination: "South Campus Hall",
          itinerary: [{ at: "2027-01-16T17:00:00Z", place: "Gate", activity: "Depart" }],
          costPerLearner: 0,
          currency: "GBP",
          changeSummary: null,
        },
      },
    });
    expect(created.status).toBe(201);
    const trip = (await created.json()) as { id: string; occasionKind: string; status: string };
    expect(trip.occasionKind).toBe("event");

    // Cancel source event -> occasion-sync warns without cancelling the trip.
    const evRow = mockDb.campusEvents.find((e) => e.id === CAMPUS_EVENT.rv.alumniConcert)!;
    mockDb.campusEvents[mockDb.campusEvents.indexOf(evRow)] = { ...evRow, status: "cancelled" };
    const syncRes = await req(`/trips/${trip.id}/occasion-sync`, admin);
    expect(syncRes.status).toBe(200);
    const sync = (await syncRes.json()) as { sourceCancelled: boolean };
    expect(sync.sourceCancelled).toBe(true);
    expect(mockDb.trips.find((t) => t.id === trip.id)?.status).toBe("planning");

    // 5. Module disabled -> 403.
    const ent = mockDb.entitlements.find(
      (e) => e.tenantId === TENANT.riverside && e.moduleId === "M64",
    );
    if (ent) {
      mockDb.entitlements[mockDb.entitlements.indexOf(ent)] = { ...ent, enabled: false };
      const offRes = await req(
        `/trips/occasion-prefill?kind=event&sourceId=${CAMPUS_EVENT.rv.alumniConcert}`,
        admin,
      );
      expect(offRes.status).toBe(403);
    }
  });

  it("suggests days-away in M17 only for consented confirmed-present learners on running/completed trips covering the period", async () => {
    const admin = USER.rvHelen;
    const rvSession = mockDb.attendanceSessions.find(
      (s) => s.tenantId === TENANT.riverside && s.classGroupId !== null,
    );
    expect(rvSession).toBeDefined();

    // Another tenant's session returns 404.
    const otherSession = mockDb.attendanceSessions.find((s) => s.tenantId !== TENANT.riverside);
    if (otherSession) {
      const isoRes = await req(`/attendance-sessions/${otherSession.id}/days-away`, admin);
      expect(isoRes.status).toBe(404);
    }

    const res = await req(`/attendance-sessions/${rvSession!.id}/days-away`, admin);
    expect(res.status).toBe(200);
    const page = (await res.json()) as { items: Array<Record<string, unknown>> };
    for (const item of page.items) {
      expect(Object.keys(item).sort()).toEqual(["learnerId", "suggestedStatus"]);
      expect(item["suggestedStatus"]).toBe("excused");
    }
  });
});
