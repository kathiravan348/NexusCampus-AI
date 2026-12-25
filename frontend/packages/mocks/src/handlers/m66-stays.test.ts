import { TripStaysViewSchema } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, USER } from "../fixtures";
import { TRIP } from "../fixtures/ids-stage6-trips";
import { server } from "../node";

const tenant = TENANT.riverside;
const campId = TRIP.rv.camp;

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

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M66 overnight stays handlers", () => {
  it("plans rooms and duties, enforces bed caps and separation, preserves earlier nights and scopes access", async () => {
    const trip = mockDb.trips.find((t) => t.id === campId)!;
    const ver = mockDb.tripVersions.find(
      (v) => v.tripId === campId && v.version === trip.currentVersion,
    )!;
    ver.overnight = true;
    ver.departsAt = "2027-01-10T08:00:00Z";
    ver.returnsAt = "2027-01-12T16:00:00Z";
    const otherLearner = mockDb.learners.find(
      (l) => l.tenantId === tenant && !trip.learnerIds.includes(l.id),
    )!;
    if (trip.learnerIds.length < 2) trip.learnerIds.push(otherLearner.id);
    const [learner1, learner2] = [trip.learnerIds[0]!, trip.learnerIds[1]!];
    const staff1 = trip.leaderStaffProfileId;
    const staff2 = trip.staffStaffProfileIds[0]!;
    const staff2User = mockDb.users.find(
      (u) => u.personId === mockDb.roleProfiles.find((rp) => rp.id === staff2)?.personId,
    )!;

    const planRes = await req(
      "POST",
      `/trips/${campId}/stays/plan`,
      USER.rvHelen,
      {
        tripVersion: trip.currentVersion,
        rooms: [
          { stayPlace: "Camp Lodge", label: "Room 1", beds: 1, occupantKind: "learner" },
          { stayPlace: "Camp Lodge", label: "Room 2", beds: 2, occupantKind: "learner" },
          { stayPlace: "Camp Lodge", label: "Staff 1", beds: 2, occupantKind: "staff" },
        ],
        duties: [{ night: "2027-01-10", staffProfileIds: [staff2] }],
      },
      { key: "s1" },
    );
    expect(planRes.status).toBe(200);
    const sv = TripStaysViewSchema.parse(await planRes.json());
    expect(sv.nights.map((n) => n.night)).toEqual(["2027-01-10", "2027-01-11"]);
    expect(sv.nightsWithoutDuty).toEqual(["2027-01-11"]);
    const [r1, r2, s1] = [sv.rooms[0]!.id, sv.rooms[1]!.id, sv.rooms[2]!.id];

    // Staff/learner mix refused (409); over-beds refused (409).
    expect(
      (
        await req(
          "POST",
          `/trips/${campId}/room-placements`,
          USER.rvHelen,
          {
            tripVersion: trip.currentVersion,
            personKind: "staff",
            personRefId: staff1,
            roomId: r1,
            fromNight: "2027-01-10",
          },
          { key: "s2" },
        )
      ).status,
    ).toBe(409);
    expect(
      (
        await req(
          "POST",
          `/trips/${campId}/room-placements`,
          USER.rvHelen,
          {
            tripVersion: trip.currentVersion,
            personKind: "learner",
            personRefId: learner1,
            roomId: s1,
            fromNight: "2027-01-10",
          },
          { key: "s3" },
        )
      ).status,
    ).toBe(409);
    expect(
      (
        await req(
          "POST",
          `/trips/${campId}/room-placements`,
          USER.rvHelen,
          {
            tripVersion: trip.currentVersion,
            personKind: "learner",
            personRefId: learner1,
            roomId: r1,
            fromNight: "2027-01-10",
          },
          { key: "s4" },
        )
      ).status,
    ).toBe(201);
    expect(
      (
        await req(
          "POST",
          `/trips/${campId}/room-placements`,
          USER.rvHelen,
          {
            tripVersion: trip.currentVersion,
            personKind: "learner",
            personRefId: learner2,
            roomId: r1,
            fromNight: "2027-01-10",
          },
          { key: "s5" },
        )
      ).status,
    ).toBe(409);

    // Move learner1 to Room 2 on night 2 with reason; night 1 stays Room 1!
    const moveRes = await req(
      "POST",
      `/trips/${campId}/room-placements`,
      USER.rvHelen,
      {
        tripVersion: trip.currentVersion,
        personKind: "learner",
        personRefId: learner1,
        roomId: r2,
        fromNight: "2027-01-11",
        changeReason: "rebalance",
      },
      { key: "s6" },
    );
    expect(moveRes.status).toBe(201);
    const moved = TripStaysViewSchema.parse(await moveRes.json());
    expect(moved.nights[0]!.rooms[0]!.occupants.map((o) => o.personRefId)).toEqual([learner1]);
    expect(moved.nights[1]!.rooms[0]!.occupants).toEqual([]);
    expect(moved.nights[1]!.rooms[1]!.occupants.map((o) => o.personRefId)).toEqual([learner1]);

    // Other tenant and guardian get 404.
    expect(
      (
        await req("GET", `/trips/${campId}/stays`, USER.lsPriya, undefined, {
          tenantId: TENANT.littleSteps,
        })
      ).status,
    ).toBe(404);
    const miaLearner = mockDb.learners.find((l) => l.id === learner1)!;
    const rel = mockDb.guardianRelationships.find((r) => r.learnerPersonId === miaLearner.personId);
    const guardianUser = rel
      ? mockDb.users.find((u) => u.personId === rel.guardianPersonId)
      : undefined;
    if (guardianUser) {
      expect((await req("GET", `/trips/${campId}/stays`, guardianUser.id)).status).toBe(404);
    }

    // Night check via /trip-journey-marks: non-manager staff2 on duty night 1 succeeds, night 2 gets 403!
    for (const a of mockDb.roleAssignments.filter((x) => x.userId === staff2User.id)) {
      const role = mockDb.roles.find((r) => r.id === a.roleId);
      if (role) {
        role.permissions = role.permissions.filter((p) => p !== "m66.trips.manage");
        if (!role.permissions.includes("m66.rollcall.record")) {
          role.permissions.push("m66.rollcall.record");
        }
      }
    }
    const now = new Date(Date.now() - 2000).toISOString();
    const cid = crypto.randomUUID();
    const mark = {
      tripId: campId,
      tripVersion: trip.currentVersion,
      checkpointId: moved.nights[0]!.nightCheck!.checkpointId,
      personKind: "learner",
      personRefId: learner1,
      status: "present",
      recordedAt: now,
      clientId: cid,
      deviceId: "dev-n1",
    };
    expect((await req("POST", "/trip-journey-marks", staff2User.id, mark)).status).toBe(201);
    expect((await req("POST", "/trip-journey-marks", staff2User.id, mark)).status).toBe(200);
    expect(
      (await req("POST", "/trip-journey-marks", staff2User.id, { ...mark, deviceId: "other" }))
        .status,
    ).toBe(409);
    expect(
      (
        await req("POST", "/trip-journey-marks", staff2User.id, {
          ...mark,
          checkpointId: moved.nights[1]!.nightCheck!.checkpointId,
          clientId: crypto.randomUUID(),
        })
      ).status,
    ).toBe(403);
  });
});
