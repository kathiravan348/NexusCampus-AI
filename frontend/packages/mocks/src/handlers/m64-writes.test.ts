import {
  CampusEventInputSchema,
  CampusEventSchema,
  ClubSchema,
  ClubMembershipSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { LEARNER, TENANT, USER } from "../fixtures";
import { server } from "../node";

const tenant = TENANT.riverside;
function write(
  path: string,
  body: unknown,
  user: string = USER.rvHelen,
  method = "POST",
  key = crypto.randomUUID(),
) {
  return fetch("http://localhost/api/v1" + path, {
    method,
    headers: {
      [MOCK_HEADER.tenant]: tenant,
      [MOCK_HEADER.user]: user,
      "Content-Type": "application/json",
      "Idempotency-Key": key,
    },
    body: JSON.stringify(body),
  });
}
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M64 manager writes", () => {
  it("creates, publishes and completes an event and replays a create only once", async () => {
    const source = mockDb.campusEvents.find((row) => row.tenantId === tenant)!;
    const data = CampusEventInputSchema.parse({
      campusId: null,
      title: source.title,
      kind: source.kind,
      startsAt: source.startsAt,
      endsAt: source.endsAt,
      venue: source.venue,
      audiences: source.audiences,
      capacity: 2,
      ticketPrice: null,
      currency: null,
    });
    const key = crypto.randomUUID();
    const before = mockDb.auditEvents.length;
    const response = await write("/campus-events", data, USER.rvHelen, "POST", key);
    expect(response.status).toBe(201);
    const event = CampusEventSchema.parse(await response.json());
    expect(event.status).toBe("draft");
    const replay = await write("/campus-events", data, USER.rvHelen, "POST", key);
    expect(await replay.json()).toEqual(event);
    expect(mockDb.auditEvents.length).toBe(before + 1);
    const patch = (status: string) =>
      write("/campus-events/" + event.id, { status }, USER.rvHelen, "PATCH");
    expect((await patch("published")).status).toBe(200);
    expect((await patch("completed")).status).toBe(200);
    expect((await patch("published")).status).toBe(409);
    expect((await write("/campus-events", { private: "secret" })).status).toBe(422);
  });

  it("enforces membership limits, leader scope and leaving", async () => {
    const person = mockDb.users.find((row) => row.id === USER.rvTom)!.personId;
    const staff = mockDb.roleProfiles.find(
      (row) => row.personId === person && row.kind === "staff",
    )!;
    const data = {
      name: "New club",
      category: "Music",
      leaderStaffProfileIds: [staff.id],
      meetingPattern: null,
      maxMembers: 1,
      active: true,
    };
    const response = await write("/clubs", data);
    expect(response.status).toBe(201);
    const club = ClubSchema.parse(await response.json());
    const membership = { clubId: club.id, learnerId: LEARNER.rvOliver, role: "member" };
    const added = await write("/club-memberships", membership, USER.rvTom);
    expect(added.status).toBe(201);
    const member = ClubMembershipSchema.parse(await added.json());
    expect((await write("/club-memberships", membership)).status).toBe(409);
    expect(
      (await write("/club-memberships", { ...membership, learnerId: LEARNER.rvLeo })).status,
    ).toBe(409);
    const other = ClubSchema.parse(
      await (
        await write("/clubs", {
          ...data,
          leaderStaffProfileIds: [
            mockDb.roleProfiles.find(
              (row) =>
                row.personId === mockDb.users.find((u) => u.id === USER.rvHelen)!.personId &&
                row.kind === "staff",
            )!.id,
          ],
        })
      ).json(),
    );
    expect(
      (await write("/club-memberships", { ...membership, clubId: other.id }, USER.rvTom)).status,
    ).toBe(404);
    expect((await write("/club-memberships/" + member.id + "/leave", {}, USER.rvTom)).status).toBe(
      200,
    );
    expect((await write("/club-memberships/" + member.id + "/leave", {})).status).toBe(409);
  });

  it("denies writes when M64 is disabled", async () => {
    const index = mockDb.entitlements.findIndex(
      (row) => row.tenantId === tenant && row.moduleId === "M64",
    );
    expect(index).toBeGreaterThanOrEqual(0);
    mockDb.entitlements.splice(index, 1);
    expect((await write("/campus-events", {})).status).toBe(403);
  });

  it("appends opposite house points and denies guardian staff writes", async () => {
    const house = mockDb.houses.find((row) => row.tenantId === tenant)!;
    const data = {
      houseId: house.id,
      points: 12,
      reason: "Private reason",
      learnerId: null,
      eventId: null,
    };
    const count = mockDb.housePoints.length;
    expect((await write("/house-points", data, USER.rvTom)).status).toBe(201);
    expect((await write("/house-points", { ...data, points: -12 }, USER.rvTom)).status).toBe(201);
    expect(mockDb.housePoints.slice(count).map((row) => row.points)).toEqual([12, -12]);
    expect(JSON.stringify(mockDb.auditEvents)).not.toContain(data.reason);
    for (const path of [
      "/campus-events",
      "/clubs",
      "/club-memberships",
      "/club-memberships/x/leave",
      "/house-points",
      "/event-plan-drafts/x/decide",
      "/event-registrations/x/check-in",
    ]) {
      expect((await write(path, {}, USER.rvGrace)).status).toBe(403);
    }
    const draft = mockDb.eventPlanDrafts.find((row) => row.tenantId === tenant)!;
    draft.decision = "pending";
    draft.decidedAt = null;
    draft.decidedByStaffProfileId = null;
    expect(
      (await write("/event-plan-drafts/" + draft.id + "/decide", { decision: "accepted" })).status,
    ).toBe(200);
    expect(
      (await write("/event-plan-drafts/" + draft.id + "/decide", { decision: "accepted" })).status,
    ).toBe(409);
  });
});
