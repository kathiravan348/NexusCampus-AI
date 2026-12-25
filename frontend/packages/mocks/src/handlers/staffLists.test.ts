import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { CAMPUS, TENANT, USER } from "../fixtures";
import { server } from "../node";

/* Staff lists of personal records follow the place of the reader's right (NEX-880), as the backend. */

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

const { riverside } = TENANT;
const get = (path: string, user: string) =>
  fetch(`http://localhost/api/v1${path}`, {
    headers: { [MOCK_HEADER.tenant]: riverside, [MOCK_HEADER.user]: user },
  });

async function rows(path: string, user: string) {
  const join = path.includes("?") ? "&" : "?";
  const response = await get(`${path}${join}pageSize=100`, user);
  expect(response.status, path).toBe(200);
  return ((await response.json()) as { items: Record<string, unknown>[] }).items;
}

/** Tom teaches at the north campus; here he also holds every right the lists need, for that campus only. */
function widen(...codes: string[]) {
  const assignment = mockDb.roleAssignments.find((row) => row.userId === USER.rvTom)!;
  const role = mockDb.roles.find((row) => row.id === assignment.roleId)!;
  expect(assignment.scope).toEqual({ kind: "campus", targetId: CAMPUS.riversideNorth });
  const id = "role-880";
  mockDb.roles.push({
    ...role,
    id,
    permissions: [...new Set([...role.permissions, ...codes])] as typeof role.permissions,
  });
  assignment.roleId = id;
}

const learnersOf = (campusId: string) =>
  mockDb.learners.filter((row) => row.tenantId === riverside && row.campusId === campusId);

it("lists learners, families, attendance and fees of the own campus only", async () => {
  widen("m17.leave.decide", "m18.fees.read", "m12.admissions.read");
  const north = new Set(learnersOf(CAMPUS.riversideNorth).map((row) => row.id));
  const south = learnersOf(CAMPUS.riversideSouth);
  expect(north.size).toBeGreaterThan(0);
  expect(south.length).toBeGreaterThan(0);
  const people = new Map(mockDb.learners.map((row) => [row.personId, row.id]));

  expect(new Set((await rows("/learners", USER.rvTom)).map((row) => row["id"]))).toEqual(north);
  expect(await rows("/learners", USER.rvHelen)).toHaveLength(north.size + south.length);
  for (const path of ["/guardian-relationships", "/authorised-pickups"]) {
    for (const row of await rows(path, USER.rvTom)) {
      expect(north.has(people.get(String(row["learnerPersonId"]))!), path).toBe(true);
    }
  }
  for (const path of ["/leave-requests", "/fee-invoices", "/concessions"]) {
    for (const row of await rows(path, USER.rvTom)) {
      expect(north.has(String(row["learnerId"])), path).toBe(true);
    }
  }
  // The Bennett children go to both campuses: the household names only the child in reach.
  for (const row of await rows("/households", USER.rvTom)) {
    const children = row["learnerPersonIds"] as string[];
    expect(children.length).toBeGreaterThan(0);
    expect(children.every((id) => north.has(people.get(id)!))).toBe(true);
  }
  const campusOfClass = new Map(mockDb.classGroups.map((row) => [row.id, row.campusId]));
  for (const row of await rows("/attendance-sessions", USER.rvTom)) {
    expect(campusOfClass.get(String(row["classGroupId"]))).toBe(CAMPUS.riversideNorth);
  }
  for (const row of await rows("/enquiries", USER.rvTom)) {
    expect(row["campusId"]).toBe(CAMPUS.riversideNorth);
  }
  const far = south[0]!;
  for (const path of [
    `/learners/${far.id}`,
    `/learners/${far.id}/enrolments`,
    `/learners/${far.id}/documents`,
    `/fee-invoices?learnerId=${far.id}`,
    `/guardian-relationships?learnerPersonId=${far.personId}`,
  ]) {
    expect((await get(path, USER.rvTom)).status, path).toBe(404);
    expect((await get(path, USER.rvHelen)).status, path).toBe(200);
  }
});

it("shows colleagues to all staff, families only at the own campus", async () => {
  const south = learnersOf(CAMPUS.riversideSouth).map((row) => row.personId);
  const tom = new Set((await rows("/people", USER.rvTom)).map((row) => row["id"]));
  const helen = new Set((await rows("/people", USER.rvHelen)).map((row) => row["id"]));
  expect(south.some((id) => tom.has(id))).toBe(false);
  expect(south.every((id) => helen.has(id))).toBe(true);
  const staff = mockDb.roleProfiles.filter(
    (row) => row.tenantId === riverside && row.kind === "staff",
  );
  expect(staff.every((row) => tom.has(row.personId))).toBe(true);
});

it("hides health flags where the restricted right is held for another campus", async () => {
  const learner = learnersOf(CAMPUS.riversideNorth)[0]!;
  learner.healthFlags = [{ kind: "allergy", label: "Nuts", note: null }];
  const flags = async () =>
    ((await (await get(`/learners/${learner.id}`, USER.rvTom)).json()) as typeof learner)
      .healthFlags;
  const assignment = mockDb.roleAssignments.find((row) => row.userId === USER.rvTom)!;
  const role = mockDb.roles.find((row) => row.id === assignment.roleId)!;
  mockDb.roles.push({
    ...role,
    id: "role-881",
    permissions: ["m13.learner.read_restricted"] as typeof role.permissions,
  });
  const other = {
    ...assignment,
    id: "ra-881",
    roleId: "role-881",
    scope: { kind: "campus" as const, targetId: CAMPUS.riversideSouth as string },
  };
  mockDb.roleAssignments.push(other);
  expect(await flags()).toEqual([]);
  other.scope.targetId = CAMPUS.riversideNorth;
  expect(await flags()).toHaveLength(1);
});
