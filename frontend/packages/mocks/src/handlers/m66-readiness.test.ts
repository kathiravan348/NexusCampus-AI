import {
  ApiErrorSchema,
  JourneyViewSchema,
  TripMessagesSchema,
  TripReadinessSchema,
  TripStaysViewSchema,
  type JourneyView,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, USER } from "../fixtures";
import { TRIP } from "../fixtures/ids-stage6-trips";
import { server } from "../node";
import { groupsStore } from "./m66-groups-store";

const tenant = TENANT.riverside;
const campId = TRIP.rv.camp;
const learner = () => mockDb.trips.find((t) => t.id === campId)!.learnerIds[0]!;
const leaderUser = () => {
  const { leaderStaffProfileId } = mockDb.trips.find((t) => t.id === campId)!;
  const { personId } = mockDb.roleProfiles.find((p) => p.id === leaderStaffProfileId)!;
  return mockDb.users.find((u) => u.personId === personId)!.id;
};

function call(method: "GET" | "POST", path: string, user: string, body?: unknown) {
  return fetch(`http://localhost/api/v1${path}`, {
    method,
    headers: {
      [MOCK_HEADER.tenant]: tenant,
      [MOCK_HEADER.user]: user,
      "Content-Type": "application/json",
      "Idempotency-Key": crypto.randomUUID(),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
const readiness = async (user: string = USER.rvHelen) =>
  TripReadinessSchema.parse(await (await call("GET", `/trips/${campId}/readiness`, user)).json());
const messages = async (user: string = USER.rvGrace) =>
  TripMessagesSchema.parse(await (await call("GET", `/trips/${campId}/messages`, user)).json())
    .items;
const openSafety = async () =>
  (await readiness()).items.filter((i) => i.safety && i.state === "open").map((i) => i.code);
async function refused(action: "confirm" | "start") {
  const response = await call("POST", `/trips/${campId}/status`, USER.rvHelen, { action });
  expect(response.status).toBe(409);
  return ApiErrorSchema.parse(await response.json()).error.details?.map((d) => d.path) ?? [];
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

const plan = {
  tripVersion: 2,
  checkpoints: [
    { kind: "departure", name: "Leave", place: "Gate", plannedAt: null },
    { kind: "stop", name: "Lunch", place: "Services", plannedAt: null },
    { kind: "activity", name: "Camp", place: "Lake", plannedAt: null },
    { kind: "return", name: "Back", place: "Gate", plannedAt: null },
  ],
  helpers: [],
};

async function planNights() {
  const stays = TripStaysViewSchema.parse(
    await (await call("GET", `/trips/${campId}/stays`, USER.rvHelen)).json(),
  );
  const { leaderStaffProfileId } = mockDb.trips.find((t) => t.id === campId)!;
  const saved = await call("POST", `/trips/${campId}/stays/plan`, USER.rvHelen, {
    tripVersion: 2,
    rooms: [{ stayPlace: "Lodge", label: "Oak", beds: 2, occupantKind: "learner" }],
    duties: stays.nights.map((n) => ({
      night: n.night,
      staffProfileIds: [leaderStaffProfileId],
    })),
  });
  expect(saved.status).toBe(200);
  const { rooms, nights } = TripStaysViewSchema.parse(await saved.json());
  const room = await call("POST", `/trips/${campId}/room-placements`, USER.rvHelen, {
    tripVersion: 2,
    personKind: "learner",
    personRefId: learner(),
    roomId: rooms[0]!.id,
    fromNight: nights[0]!.night,
  });
  expect(room.status).toBe(201);
}

async function count(view: JourneyView, kind: string, skip: string[] = [], user = leaderUser()) {
  const cp = view.checkpoints.find((c) => c.kind === kind)!;
  const base = { tripId: campId, tripVersion: 2, checkpointId: cp.id, deviceId: "dev-1" };
  for (const p of view.participants.filter((x) => !skip.includes(x.refId))) {
    const mark = await call("POST", "/trip-journey-marks", user, {
      ...base,
      personKind: p.kind,
      personRefId: p.refId,
      status: "present",
      recordedAt: new Date(Date.now() - 5000).toISOString(),
      clientId: crypto.randomUUID(),
    });
    expect(mark.status).toBe(201);
  }
  const cleared = await call("POST", "/trip-journey-clearances", user, {
    ...base,
    clearedAt: new Date(Date.now() - 1000).toISOString(),
    exceptedPeople: skip.map((refId) => ({ kind: "learner", refId })),
    reason: skip.length > 0 ? "Comes later" : null,
    clientId: crypto.randomUUID(),
  });
  expect(cleared.status).toBe(201);
}

describe("M66 readiness and family count messages (NEX-837)", () => {
  it("takes the demo camp to running once its nights are planned, with the cost still open", async () => {
    expect(await openSafety()).toEqual(["night_duty", "night_rooms"]);
    expect(await refused("start")).toEqual(["night_duty", "night_rooms"]);
    await planNights();
    const view = await readiness();
    expect(view.ready).toBe(true);
    const cost = view.items.find((i) => i.code === "cost")!;
    expect(cost.state).toBe("open");
    expect(cost.people.map((p) => p.refId)).toEqual([learner()]);

    // Trip staff see that a cost is open, never whose; a guardian cannot open the list at all.
    const own = (await readiness(leaderUser())).items.find((i) => i.code === "cost")!;
    expect(own).toMatchObject({ state: "open", openCount: null, people: [], waivedCount: null });
    expect((await call("GET", `/trips/${campId}/readiness`, USER.rvGrace)).status).toBe(404);

    const saved = await call("POST", `/trips/${campId}/journey/plan`, USER.rvHelen, plan);
    const journey = JourneyViewSchema.parse(await saved.json());
    await count(journey, "departure");
    const start = await call("POST", `/trips/${campId}/status`, USER.rvHelen, { action: "start" });
    expect(start.status).toBe(200);
  });

  it("opens the consent item again after one refusal, and for a new version", async () => {
    const given = mockDb.tripConsents.find((c) => c.tripId === campId && c.tripVersion === 2)!;
    const again = { ...given, id: "consent-back", decision: "withdrawn" as const };
    mockDb.tripConsents.push({ ...again, at: new Date().toISOString() });
    const view = await readiness();
    expect(view.consentVersions.map((v) => [v.version, v.waiting.map((w) => w.state)])).toEqual([
      [2, ["refused"]],
      [1, []],
    ]);
    expect(await refused("start")).toContain("consent");
  });

  it("asks for a place on the bus and a checked bus", async () => {
    const trip = mockDb.trips.find((t) => t.id === campId)!;
    groupsStore().buses.push({
      id: "bus-test",
      tripId: campId,
      tripVersion: 2,
      position: 0,
      label: "Coach",
      seats: 40,
      vehicleId: null,
      studentLeaderLearnerId: null,
      studentLeaderMinAge: null,
      studentLeaderActive: false,
    });
    const view = await readiness();
    const places = view.items.find((i) => i.code === "bus_places")!;
    expect(places.openCount).toBe(2 + trip.staffStaffProfileIds.length);
    expect(view.items.find((i) => i.code === "bus_checks")).toMatchObject({
      state: "open",
      openCount: 1,
    });
  });

  it("tells a family once per completed count, and nothing for a learner who was not counted", async () => {
    const saved = await call("POST", `/trips/${campId}/journey/plan`, USER.rvHelen, plan);
    const journey = JourneyViewSchema.parse(await saved.json());
    await count(journey, "departure", [learner()]);
    expect(await messages()).toEqual([]);

    // The late count of the learner completes it for the family; a second mark adds nothing.
    await count(journey, "departure");
    await count(journey, "departure");
    await count(journey, "stop");
    await count(journey, "activity");
    await count(journey, "return");
    const items = await messages();
    expect(items.map((m) => m.kind).sort()).toEqual(["arrived", "left", "returned"]);
    expect(new Set(items.map((m) => m.learnerId))).toEqual(new Set([learner()]));
    expect(await messages(USER.rvHelen)).toEqual([]);

    const { personId } = mockDb.learners.find((l) => l.id === learner())!;
    const person = mockDb.people.find((p) => p.id === personId)!;
    person.isMinor = false;
    expect(await messages()).toEqual([]);
  });
});
