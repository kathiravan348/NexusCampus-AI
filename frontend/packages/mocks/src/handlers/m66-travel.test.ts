import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { setupServer } from "msw/node";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, USER } from "../fixtures";
import { TRIP } from "../fixtures/ids-stage6-trips";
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

describe("m66-travel MSW handlers", () => {
  it("enforces hired papers, driving rules, overlaps, audited contacts and learner-free driver sheet", async () => {
    const trip = mockDb.trips.find((t) => t.id === TRIP.rv.camp)!;
    trip.status = "confirmed";
    const ver = mockDb.tripVersions.find(
      (v) => v.tripId === trip.id && v.version === trip.currentVersion,
    )!;
    ver.departsAt = "2026-12-20T06:00:00Z";
    ver.returnsAt = "2026-12-22T18:00:00Z";

    const gp = (await (
      await req(`/trips/${trip.id}/groups/plan`, USER.rvHelen, {
        method: "POST",
        key: "gp-1",
        body: {
          tripVersion: trip.currentVersion,
          buses: [
            { label: "Coach 1", seats: 40, vehicleId: null },
            { label: "Coach 2", seats: 40, vehicleId: null },
          ],
          groups: [{ busIndex: 0, label: "Group A", staffProfileId: trip.leaderStaffProfileId }],
        },
      })
    ).json()) as { buses: { id: string }[] };
    const [bus1, bus2] = [gp.buses[0]!.id, gp.buses[1]!.id];

    // Unconfigured driving rule returns unconfigured with no breaches.
    const init = (await (await req(`/trips/${trip.id}/travel`, USER.rvHelen)).json()) as {
      ruleStatus: string;
      breaches: unknown[];
    };
    expect(init.ruleStatus).toBe("unconfigured");
    expect(init.breaches).toHaveLength(0);

    // Save travel plan with driver on bus 1, refuse overlap on bus 2.
    expect(
      (
        await req(`/trips/${trip.id}/buses/${bus1}/travel`, USER.rvHelen, {
          method: "POST",
          key: "tr-1",
          body: {
            tripVersion: trip.currentVersion,
            schoolPhone: "+442079460000",
            stops: [
              {
                kind: "rest",
                place: "Highway Plaza",
                plannedAt: "2026-12-20T09:00:00Z",
                minutes: 30,
                createCheckpoint: true,
              },
            ],
            drivers: [
              {
                role: "primary",
                staffProfileId: GATE_STAFF.rv,
                startsAt: "2026-12-20T06:00:00Z",
                endsAt: "2026-12-20T12:00:00Z",
              },
            ],
          },
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await req(`/trips/${trip.id}/buses/${bus2}/travel`, USER.rvHelen, {
          method: "POST",
          key: "tr-2",
          body: {
            tripVersion: trip.currentVersion,
            stops: [],
            drivers: [
              {
                role: "relief",
                staffProfileId: GATE_STAFF.rv,
                startsAt: "2026-12-20T11:00:00Z",
                endsAt: "2026-12-20T14:00:00Z",
              },
            ],
          },
        })
      ).status,
    ).toBe(409);

    // Verified rule shows stretch breach with source.
    const ruled = (await (
      await req(`/trips/${trip.id}/driving-rule`, USER.rvHelen, {
        method: "POST",
        key: "rule-1",
        body: {
          maxDriveMinutes: 240,
          minBreakMinutes: 45,
          maxDailyDriveMinutes: 540,
          source: "UK Drivers Hours Regs",
        },
      })
    ).json()) as { ruleStatus: string; breaches: { source: string }[] };
    expect(ruled.ruleStatus).toBe("breaches_found");
    expect(ruled.breaches[0]?.source).toBe("UK Drivers Hours Regs");

    // Hired bus paper expiring 1 day before return blocks readiness; driver sheet hides learner names.
    const hired = (await (
      await req(`/trips/${trip.id}/buses/${bus1}/hired`, USER.rvHelen, {
        method: "POST",
        key: "h-1",
        body: {
          tripVersion: trip.currentVersion,
          company: "Premier Coaches",
          plate: "UK26BUS",
          seats: 40,
          driverName: "Sam Coach",
          driverPhone: "+447700900111",
          schoolPhone: "+442079460000",
          papers: [
            { kind: "registration", last4: "1111", validUntil: "2026-12-30" },
            { kind: "insurance", last4: "2222", validUntil: "2026-12-21" },
            { kind: "permit", last4: "3333", validUntil: "2026-12-30" },
            { kind: "fitness", last4: "4444", validUntil: "2026-12-30" },
            { kind: "driver_licence", last4: "5555", validUntil: "2026-12-30" },
          ],
        },
      })
    ).json()) as { buses: { readyForDeparture: boolean }[] };
    expect(hired.buses[0]?.readyForDeparture).toBe(false);
    expect(JSON.stringify(hired)).not.toContain("Sam Coach");

    const contacts = await req(`/trips/${trip.id}/travel/hired-contacts`, USER.rvHelen);
    expect(contacts.headers.get("cache-control")).toBe("no-store");
    expect(JSON.stringify(await contacts.json())).toContain("Sam Coach");

    const sheet = await (
      await req(`/trips/${trip.id}/buses/${bus1}/driver-sheet`, USER.rvHelen)
    ).json();
    expect(JSON.stringify(sheet)).toContain("+442079460000");
    expect(JSON.stringify(sheet)).not.toContain("Mia");
  });

  it("needs a named vehicle, and keeps shared count points in time order", async () => {
    const trip = mockDb.trips.find((t) => t.id === TRIP.rv.camp)!;
    const tripVersion = trip.currentVersion;
    const send = (path: string, key: string, body: object) =>
      req(`/trips/${trip.id}${path}`, USER.rvHelen, { method: "POST", key, body });
    const names = async () =>
      (
        (await (await req(`/trips/${trip.id}/journey`, USER.rvHelen)).json()) as {
          checkpoints: { name: string }[];
        }
      ).checkpoints.map((c) => c.name);
    const plan = {
      tripVersion,
      checkpoints: [
        { kind: "departure", name: "Gate", place: "Campus", plannedAt: "2026-12-20T06:00:00Z" },
        { kind: "return", name: "Back", place: "Campus", plannedAt: "2026-12-22T18:00:00Z" },
      ],
      helpers: [],
    };
    expect((await send("/journey/plan", "jp-1", plan)).status).toBe(200);
    const gp = (await (
      await send("/groups/plan", "gp-2", {
        tripVersion,
        buses: [
          { label: "Coach 1", seats: 10, vehicleId: null },
          { label: "Coach 2", seats: 10, vehicleId: null },
        ],
        groups: [{ busIndex: 0, label: "Group A", staffProfileId: trip.leaderStaffProfileId }],
      })
    ).json()) as { buses: { id: string }[] };
    const [one, two] = gp.buses.map((b) => b.id);
    const stop = (place: string, hour: string) => ({
      kind: "rest",
      place,
      plannedAt: `2026-12-20T${hour}:00:00Z`,
      minutes: 30,
      createCheckpoint: true,
    });

    // A bus with neither a school vehicle nor a hire is not ready.
    const before = (await (await req(`/trips/${trip.id}/travel`, USER.rvHelen)).json()) as {
      allBusesReady: boolean;
    };
    expect(before.allBusesReady).toBe(false);

    const vehicle = mockDb.vehicles.find((v) => v.tenantId === TENANT.riverside && v.active)!;
    const small = await send(`/buses/${one}/travel`, "v-0", { tripVersion, vehicleId: "veh-none" });
    expect(small.status).toBe(404);
    const saved = (await (
      await send(`/buses/${one}/travel`, "v-1", {
        tripVersion,
        vehicleId: vehicle.id,
        stops: [stop("Plaza", "09"), stop("Lake", "12")],
      })
    ).json()) as { buses: { vehicleId: string | null }[] };
    expect(saved.buses[0]?.vehicleId).toBe(vehicle.id);
    await send(`/buses/${two}/travel`, "v-2", { tripVersion, stops: [stop("Plaza", "09")] });
    expect(await names()).toEqual(["Gate", "Plaza", "Lake", "Back"]);

    // Bus 1 drops both stops: the one bus 2 still uses stays, and a new plan keeps the link.
    await send(`/buses/${one}/travel`, "v-3", { tripVersion, stops: [] });
    expect(await names()).toEqual(["Gate", "Plaza", "Back"]);
    const stopPoint = {
      kind: "stop",
      name: "Plaza",
      place: "Plaza",
      plannedAt: "2026-12-20T09:00:00Z",
    };
    const again = { ...plan, checkpoints: [plan.checkpoints[0], stopPoint, plan.checkpoints[1]] };
    expect((await send("/journey/plan", "jp-2", again)).status).toBe(200);
    const view = (await (await req(`/trips/${trip.id}/travel`, USER.rvHelen)).json()) as {
      buses: { stops: { checkpointId: string | null }[] }[];
    };
    expect(view.buses[1]?.stops[0]?.checkpointId).not.toBeNull();
  });
});
