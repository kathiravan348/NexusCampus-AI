import {
  ApiErrorSchema,
  CampusEventSchema,
  ClubMembershipSchema,
  ClubSchema,
  EventPlanDraftSchema,
  EventRegistrationSchema,
  HousePointSchema,
  HouseSchema,
  pageSchema,
} from "@nexus/contracts";
import { z } from "zod";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER, ofTenant } from "../context";
import { mockDb, resetMockDb } from "../db";
import { LEARNER, TENANT, USER, roleId } from "../fixtures";
import { CAMPUS_EVENT, CLUB, EVENT_REGISTRATION, HOUSE } from "../fixtures/ids-stage6-activities";
import { server } from "../node";
import type { Parser } from "./route";
import { nextFirst } from "./route";

const rv = TENANT.riverside;
const EventPage = pageSchema(CampusEventSchema);
const ClubPage = pageSchema(ClubSchema);
const MembershipPage = pageSchema(ClubMembershipSchema);
const RegistrationPage = pageSchema(EventRegistrationSchema);
const MaskedRegistrationPage = pageSchema(z.strictObject(EventRegistrationSchema.shape));
const HousePage = pageSchema(HouseSchema);
const PointPage = pageSchema(HousePointSchema);
const DraftPage = pageSchema(EventPlanDraftSchema);

function get(path: string, userId: string = USER.rvHelen, tenantId: string = rv) {
  return fetch(`http://localhost/api/v1${path}`, {
    headers: { [MOCK_HEADER.tenant]: tenantId, [MOCK_HEADER.user]: userId },
  });
}

async function read<T>(response: Promise<Response>, schema: Parser<{ items: T[] }>) {
  const result = await response;
  expect(result.status, result.url).toBe(200);
  return schema.parse(await result.json()).items;
}

function learnerUser(id: string) {
  const learner = mockDb.learners.find((row) => row.id === id)!;
  return mockDb.users.find(
    (row) => row.tenantId === learner.tenantId && row.personId === learner.personId,
  )!.id;
}

function roleUser(tenantId: string, role: "admin" | "guardian") {
  return mockDb.roleAssignments.find(
    (row) => row.tenantId === tenantId && row.roleId === roleId(tenantId, role),
  )!.userId;
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M64 read handlers", () => {
  it.each(Object.values(TENANT))("serves tenant rows in contract order for %s", async (tenant) => {
    const admin = roleUser(tenant, "admin");
    const load = <T>(path: string, schema: Parser<{ items: T[] }>) =>
      read(get(path, admin, tenant), schema);
    const rows = <T extends { tenantId: string }>(items: readonly T[]) => ofTenant(items, tenant);
    mockDb.campusEvents.reverse();
    mockDb.housePoints.reverse();
    mockDb.eventRegistrations.reverse();
    expect(await load("/campus-events", EventPage)).toEqual(
      rows(mockDb.campusEvents).sort(nextFirst((row) => row.startsAt)),
    );
    expect(await load("/clubs", ClubPage)).toEqual(
      rows(mockDb.clubs).sort((a, b) => a.name.localeCompare(b.name)),
    );
    expect(await load("/club-memberships", MembershipPage)).toEqual(rows(mockDb.clubMemberships));
    expect(await load("/event-registrations", RegistrationPage)).toEqual(
      rows(mockDb.eventRegistrations).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    );
    expect(await load("/houses", HousePage)).toEqual(
      rows(mockDb.houses).sort((a, b) => a.name.localeCompare(b.name)),
    );
    expect(await load("/house-points", PointPage)).toEqual(
      rows(mockDb.housePoints).sort((a, b) => b.at.localeCompare(a.at)),
    );
    expect(await load("/event-plan-drafts", DraftPage)).toEqual(
      rows(mockDb.eventPlanDrafts).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    );
  });

  it.each([
    ["/campus-events?kind=sports", EventPage, 1],
    ["/campus-events?status=completed", EventPage, 1],
    ["/campus-events?from=2027-01-01", EventPage, 1],
    ["/campus-events?to=2026-12-31", EventPage, 1],
    ["/clubs?active=false", ClubPage, 0],
    [`/club-memberships?clubId=${CLUB.rv.athletics}`, MembershipPage, 1],
    [`/club-memberships?learnerId=${LEARNER.rvOliver}`, MembershipPage, 1],
    [`/club-memberships?learnerId=${LEARNER.rvLeo}`, MembershipPage, 0],
    [`/event-registrations?eventId=${CAMPUS_EVENT.rv.relayMeet}`, RegistrationPage, 1],
    ["/event-registrations?status=registered", RegistrationPage, 1],
    ["/houses?active=false", HousePage, 0],
    [`/house-points?houseId=${HOUSE.rv.willow}`, PointPage, 0],
    [`/house-points?eventId=${CAMPUS_EVENT.rv.relayMeet}`, PointPage, 3],
    [`/event-plan-drafts?eventId=${CAMPUS_EVENT.rv.relayMeet}`, DraftPage, 0],
    [`/event-plan-drafts?eventId=${CAMPUS_EVENT.rv.alumniConcert}`, DraftPage, 1],
    ["/event-plan-drafts?decision=pending", DraftPage, 0],
    [`/club-memberships?clubId=${CLUB.nb.design}`, MembershipPage, 0],
  ] as const)("filters %s", async (path, schema, count) => {
    expect(await read<{ id: string }>(get(path), schema)).toHaveLength(count);
  });

  it("filters events using the tenant calendar date", async () => {
    const tenant = TENANT.northbridge;
    const event = mockDb.campusEvents.find((row) => row.id === CAMPUS_EVENT.nb.openDay)!;
    event.startsAt = "2027-01-23T02:00:00Z";
    const admin = roleUser(tenant, "admin");
    const result = await read(
      get("/campus-events?from=2027-01-22&to=2027-01-22", admin, tenant),
      EventPage,
    );
    expect(result.map((row) => row.id)).toEqual([event.id]);
  });

  it("hides draft events and inactive catalogues from learners", async () => {
    const learner = learnerUser(LEARNER.rvOliver);
    const event = mockDb.campusEvents.find((row) => row.id === CAMPUS_EVENT.rv.alumniConcert)!;
    event.status = "draft";
    mockDb.clubs.find((row) => row.id === CLUB.rv.athletics)!.active = false;
    mockDb.houses.find((row) => row.id === HOUSE.rv.willow)!.active = false;
    expect(await read(get("/campus-events", learner), EventPage)).toHaveLength(1);
    expect(await read(get("/campus-events?status=draft", learner), EventPage)).toEqual([]);
    expect(await read(get("/clubs", learner), ClubPage)).toEqual([]);
    expect(await read(get("/houses", learner), HousePage)).toHaveLength(1);
  });

  it("scopes memberships to active leaders and sorts open memberships first", async () => {
    const user = mockDb.users.find((row) => row.id === USER.rvTom)!;
    const staff = mockDb.roleProfiles.find(
      (row) => row.tenantId === rv && row.personId === user.personId && row.kind === "staff",
    )!;
    const club = mockDb.clubs.find((row) => row.id === CLUB.rv.athletics)!;
    club.leaderStaffProfileIds = [staff.id];
    mockDb.clubs.push({ ...club, id: "other-club", leaderStaffProfileIds: ["other-staff"] });
    const membership = mockDb.clubMemberships.find((row) => row.clubId === club.id)!;
    mockDb.clubMemberships.push(
      { ...membership, id: "other-member", clubId: "other-club" },
      { ...membership, id: "ended-member", joinedOn: "2026-11-01", leftOn: "2026-12-01" },
      { ...membership, id: "new-member", joinedOn: "2026-11-02", learnerId: LEARNER.rvLeo },
    );
    const load = (query = "") => read(get(`/club-memberships${query}`, user.id), MembershipPage);
    expect((await load()).map((row) => row.id)).toEqual([
      "new-member",
      membership.id,
      "ended-member",
    ]);
    expect(await load("?clubId=other-club")).toEqual([]);
    staff.effectiveTo = "2000-01-01";
    expect(await load()).toEqual([]);
  });

  it("limits learner and guardian registrations and memberships to their own scope", async () => {
    const learner = learnerUser(LEARNER.rvOliver);
    const relay = mockDb.eventRegistrations.find((row) => row.id === EVENT_REGISTRATION.rv.relay)!;
    const guardian = mockDb.users.find((row) => row.id === USER.rvGrace)!;
    mockDb.eventRegistrations.push(
      {
        ...relay,
        id: "guardian-ticket",
        attendeeKind: "guardian",
        attendeeRefId: guardian.personId,
      },
      {
        ...relay,
        id: "guest-ticket",
        attendeeKind: "guest",
        attendeeRefId: null,
        guestName: "Guest",
      },
    );
    const membership = mockDb.clubMemberships.find((row) => row.clubId === CLUB.rv.athletics)!;
    mockDb.clubMemberships.push({ ...membership, id: "other-child", learnerId: LEARNER.rvLeo });
    for (const user of [learner, guardian.id]) {
      const memberships = await read(get("/club-memberships", user), MembershipPage);
      expect(memberships.map((row) => row.id)).toEqual([membership.id]);
      const registrations = await read(get("/event-registrations", user), MaskedRegistrationPage);
      expect(registrations.map((row) => row.id)).toEqual(
        user === learner
          ? [relay.id]
          : [EVENT_REGISTRATION.rv.concert, relay.id, "guardian-ticket"],
      );
    }
    const teacher = USER.rvTom;
    const teacherPerson = mockDb.users.find((row) => row.id === teacher)!.personId;
    const staff = mockDb.roleProfiles.find(
      (row) => row.kind === "staff" && row.personId === teacherPerson,
    )!;
    mockDb.eventRegistrations.push({
      ...relay,
      id: "staff-ticket",
      attendeeKind: "staff",
      attendeeRefId: staff.id,
    });
    expect(
      (await read(get("/event-registrations", teacher), MaskedRegistrationPage)).map(
        (row) => row.id,
      ),
    ).toEqual(["staff-ticket"]);
  });

  it("masks other learner ids without changing point totals or the database", async () => {
    const point = mockDb.housePoints.find((row) => row.tenantId === rv)!;
    mockDb.housePoints.push({ ...point, id: "other-point", learnerId: LEARNER.rvLeo });
    const admin = await read(get("/house-points"), PointPage);
    for (const user of [learnerUser(LEARNER.rvOliver), USER.rvGrace]) {
      const points = await read(get("/house-points", user), PointPage);
      expect(points).toEqual(
        admin.map((row) => (row.id === "other-point" ? { ...row, learnerId: null } : row)),
      );
    }
    expect(await read(get("/house-points"), PointPage)).toEqual(admin);
  });

  it("denies AI drafts to learners, guardians and teachers", async () => {
    for (const user of [learnerUser(LEARNER.rvOliver), USER.rvGrace, USER.rvTom]) {
      const response = await get("/event-plan-drafts", user);
      expect(response.status).toBe(403);
      expect(ApiErrorSchema.parse(await response.json()).error.code).toBe("forbidden");
    }
  });

  it.each([
    ["/campus-events", "kind", "Private title"],
    ["/campus-events", "status", "invalid"],
    ["/campus-events", "from", "2026-02-30"],
    ["/campus-events", "to", "yesterday"],
    ["/clubs", "active", "yes"],
    ["/houses", "active", "yes"],
    ["/club-memberships", "clubId", ""],
    ["/event-registrations", "status", "Private guest"],
    ["/house-points", "houseId", ""],
    ["/event-plan-drafts", "decision", "Private reason"],
  ])("rejects invalid %s filters without echoing values", async (path, filter, value) => {
    const response = await get(`${path}?${filter}=${encodeURIComponent(value)}`);
    expect(response.status).toBe(400);
    const { error } = ApiErrorSchema.parse(await response.json());
    expect(error.code).toBe("invalid_request");
    expect(error.details).toEqual([{ path: filter, message: "Invalid filter value" }]);
  });
});
