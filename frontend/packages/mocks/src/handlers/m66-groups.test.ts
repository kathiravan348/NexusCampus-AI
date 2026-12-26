import { JourneyViewSchema, StudentBusListSchema, TripGroupsViewSchema } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, USER } from "../fixtures";
import { TRIP } from "../fixtures/ids-stage6-trips";
import { server } from "../node";
import { journeyStore } from "./m66-journey-store";
import { groupsStore } from "./m66-groups-store";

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

const place = (body: unknown, key: string) =>
  req("POST", `/trips/${campId}/placements`, USER.rvHelen, body, { key }).then((r) => r.status);

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M66 trip buses, groups, placements and student bus leader handlers", () => {
  it("plans buses/groups, enforces seats and move lock, scopes families and confirms student leader marks", async () => {
    const trip = mockDb.trips.find((t) => t.id === campId)!;
    const [learnerId, staff1, staff2] = [
      trip.learnerIds[0]!,
      trip.leaderStaffProfileId,
      trip.staffStaffProfileIds[0]!,
    ];

    const jPlanRes = await req(
      "POST",
      `/trips/${campId}/journey/plan`,
      USER.rvHelen,
      {
        tripVersion: 2,
        checkpoints: [
          { kind: "departure", name: "Leave", place: "Gate", plannedAt: "2027-01-10T08:00:00Z" },
          { kind: "stop", name: "Rest stop", place: "Plaza", plannedAt: "2027-01-10T09:00:00Z" },
        ],
        helpers: [],
      },
      { key: "g1" },
    );
    const jView = JourneyViewSchema.parse(await jPlanRes.json());
    const [depId, stopId] = [jView.checkpoints[0]!.id, jView.checkpoints[1]!.id];

    const gPlanRes = await req(
      "POST",
      `/trips/${campId}/groups/plan`,
      USER.rvHelen,
      {
        tripVersion: 2,
        buses: [
          { label: "Bus A", seats: 2 },
          { label: "Bus B", seats: 2 },
        ],
        groups: [
          { busIndex: 0, label: "Blue", staffProfileId: staff1 },
          { busIndex: 1, label: "Green", staffProfileId: staff2 },
        ],
      },
      { key: "g2" },
    );
    expect(gPlanRes.status).toBe(200);
    const gv = TripGroupsViewSchema.parse(await gPlanRes.json());
    const [busA, busB] = [gv.buses[0]!.id, gv.buses[1]!.id];
    const [grpA, grpB] = [gv.groups[0]!.id, gv.groups[1]!.id];

    // Seat caps include staff + learners.
    expect(
      await place({ tripVersion: 2, personKind: "staff", personRefId: staff1, busId: busA }, "g3"),
    ).toBe(201);
    expect(
      await place(
        {
          tripVersion: 2,
          personKind: "learner",
          personRefId: learnerId,
          busId: busA,
          groupId: grpA,
        },
        "g4",
      ),
    ).toBe(201);
    expect(
      await place({ tripVersion: 2, personKind: "staff", personRefId: staff2, busId: busA }, "g5"),
    ).toBe(409);
    expect(
      await place({ tripVersion: 2, personKind: "staff", personRefId: staff2, busId: busB }, "g6"),
    ).toBe(201);

    // Other tenant gets 404.
    expect(
      (
        await req("GET", `/trips/${campId}/groups`, USER.lsPriya, undefined, {
          tenantId: TENANT.littleSteps,
        })
      ).status,
    ).toBe(404);

    // Family sees only own child's bus and group label.
    const miaLearner = mockDb.learners.find((l) => l.id === learnerId)!;
    const rel = mockDb.guardianRelationships.find((r) => r.learnerPersonId === miaLearner.personId);
    const guardianUser = rel
      ? mockDb.users.find((u) => u.personId === rel.guardianPersonId)
      : undefined;
    if (guardianUser) {
      const fam = TripGroupsViewSchema.parse(
        await (await req("GET", `/trips/${campId}/groups`, guardianUser.id)).json(),
      );
      expect(fam.buses).toEqual([]);
      expect(fam.ownPlacements).toEqual([
        { learnerId, busLabel: "Bus A", groupLabel: "Blue", leaderBusId: null },
      ]);
    }

    // Student bus leader: off by default, enable on Bus A, mark provisional, bus staff confirms.
    const learnerUser = mockDb.users.find((u) => u.personId === miaLearner.personId);
    if (learnerUser) {
      mockDb.people.find((p) => p.id === miaLearner.personId)!.dateOfBirth = "2009-01-01";
      const assignment = mockDb.roleAssignments.find((a) => a.userId === learnerUser.id);
      const role = assignment ? mockDb.roles.find((r) => r.id === assignment.roleId) : undefined;
      if (role && !role.permissions.includes("m52.leader.mark")) {
        role.permissions.push("m52.leader.mark");
      }
      expect(
        (await req("GET", `/trips/${campId}/buses/${busA}/student-leader-list`, learnerUser.id))
          .status,
      ).toBe(404);
      expect(
        (
          await req(
            "POST",
            `/trips/${campId}/buses/${busA}/student-leader`,
            USER.rvHelen,
            { tripVersion: 2, learnerId, minimumAge: 15, active: true },
            { key: "g7" },
          )
        ).status,
      ).toBe(200);
      const nightId = "cp-night-test";
      journeyStore().checkpoints.push({
        ...journeyStore().checkpoints.find((c) => c.id === depId)!,
        id: nightId,
        position: 100,
        kind: "night_check",
      });
      const listRes = await req(
        "GET",
        `/trips/${campId}/buses/${busA}/student-leader-list`,
        learnerUser.id,
      );
      const busList = StudentBusListSchema.parse(await listRes.json());
      expect(busList.riders).toHaveLength(1);
      // Night checks belong to staff on duty, never to a bus list.
      expect(busList.checkpoints.some((c) => c.id === nightId)).toBe(false);
      const nightMark = await req("POST", "/trip-student-leader-marks", learnerUser.id, {
        tripId: campId,
        tripVersion: 2,
        busId: busA,
        checkpointId: nightId,
        riderLearnerId: learnerId,
        event: "boarded",
        recordedAt: new Date(Date.now() - 2000).toISOString(),
        clientId: crypto.randomUUID(),
      });
      expect(nightMark.status).toBe(404);
      const own = TripGroupsViewSchema.parse(
        await (await req("GET", `/trips/${campId}/groups`, learnerUser.id)).json(),
      );
      expect(own.ownPlacements[0]?.leaderBusId).toBe(busA);
      const gotOff = await req("POST", "/trip-student-leader-marks", learnerUser.id, {
        tripId: campId,
        tripVersion: 2,
        busId: busA,
        checkpointId: depId,
        riderLearnerId: learnerId,
        event: "got_off",
        recordedAt: new Date(Date.now() - 2000).toISOString(),
        clientId: crypto.randomUUID(),
      });
      expect(gotOff.status).toBe(409);
      const slMarkRes = await req("POST", "/trip-student-leader-marks", learnerUser.id, {
        tripId: campId,
        tripVersion: 2,
        busId: busA,
        checkpointId: depId,
        riderLearnerId: learnerId,
        event: "boarded",
        recordedAt: new Date(Date.now() - 2000).toISOString(),
        clientId: crypto.randomUUID(),
      });
      expect(slMarkRes.status).toBe(201);
      const slMarkId = ((await slMarkRes.json()) as { id: string }).id;
      const before = JourneyViewSchema.parse(
        await (await req("GET", `/trips/${campId}/journey`, USER.rvHelen)).json(),
      );
      expect(before.checkpoints[0]!.confirmedCount).toBe(0);
      const staff1User = mockDb.users.find(
        (u) => u.personId === mockDb.roleProfiles.find((rp) => rp.id === staff1)?.personId,
      )!;
      expect(
        (
          await req(
            "POST",
            `/trip-student-leader-marks/${slMarkId}/confirm`,
            staff1User.id,
            { deviceId: "dev-1" },
            { key: "g8" },
          )
        ).status,
      ).toBe(200);
      const after = JourneyViewSchema.parse(
        await (await req("GET", `/trips/${campId}/journey`, USER.rvHelen)).json(),
      );
      expect(after.checkpoints[0]!.confirmedCount).toBe(1);
    }

    // A bus leaves only with a checked school vehicle or hire.
    for (const bus of groupsStore().buses)
      bus.vehicleId = mockDb.vehicles.find((v) => v.tenantId === TENANT.riverside && v.active)!.id;

    // Between-counts move lock: refused after departure mark, allowed once stop checkpoint starts.
    const now = new Date(Date.now() - 1000).toISOString();
    expect(
      (
        await req("POST", "/trip-journey-marks", USER.rvHelen, {
          tripId: campId,
          tripVersion: 2,
          checkpointId: depId,
          personKind: "staff",
          personRefId: staff1,
          status: "present",
          recordedAt: now,
          clientId: crypto.randomUUID(),
          deviceId: "dev-1",
          busId: busA,
        })
      ).status,
    ).toBe(201);
    expect(
      await place(
        {
          tripVersion: 2,
          personKind: "learner",
          personRefId: learnerId,
          busId: busB,
          groupId: grpB,
        },
        "g9",
      ),
    ).toBe(409);
    expect(
      (
        await req("POST", "/trip-journey-marks", USER.rvHelen, {
          tripId: campId,
          tripVersion: 2,
          checkpointId: stopId,
          personKind: "staff",
          personRefId: staff1,
          status: "present",
          recordedAt: now,
          clientId: crypto.randomUUID(),
          deviceId: "dev-1",
        })
      ).status,
    ).toBe(201);
    const stopMark = {
      tripId: campId,
      tripVersion: 2,
      checkpointId: stopId,
      status: "present",
      recordedAt: new Date().toISOString(),
      deviceId: "dev-1",
    };
    const mark = (body: object) =>
      req("POST", "/trip-journey-marks", USER.rvHelen, {
        ...stopMark,
        clientId: crypto.randomUUID(),
        ...body,
      }).then((r) => r.status);
    // Bus B is counted out too and is still on the road: the learner cannot be moved onto it.
    expect(
      await mark({
        checkpointId: depId,
        personKind: "staff",
        personRefId: staff2,
        busId: busB,
      }),
    ).toBe(201);
    expect(
      await place(
        {
          tripVersion: 2,
          personKind: "learner",
          personRefId: learnerId,
          busId: busB,
          groupId: grpB,
        },
        "g10a",
      ),
    ).toBe(409);
    // Bus B starts its own next count, so both buses are off the road.
    expect(await mark({ personKind: "staff", personRefId: staff2, busId: busB })).toBe(201);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(
      await place(
        {
          tripVersion: 2,
          personKind: "learner",
          personRefId: learnerId,
          busId: busB,
          groupId: grpB,
        },
        "g10",
      ),
    ).toBe(201);
    // Counted on Bus A before the move and sent after it: accepted, and that count keeps Bus A.
    const mia = { personKind: "learner", personRefId: learnerId, busId: busA, groupId: grpA };
    expect(await mark(mia)).toBe(201);
    expect(await mark({ ...mia, recordedAt: new Date().toISOString() })).toBe(409);
    const moved = JourneyViewSchema.parse(
      await (await req("GET", `/trips/${campId}/journey`, USER.rvHelen)).json(),
    );
    expect(moved.checkpoints[1]!.people.find((p) => p.refId === learnerId)?.busId).toBe(busA);
  });
});
