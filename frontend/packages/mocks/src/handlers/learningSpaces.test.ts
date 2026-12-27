import type { CourseSpace } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { CAMPUS, TENANT, USER } from "../fixtures";
import { server } from "../node";

const riverside = TENANT.riverside;
const NOBODY = "rp-918-nobody";

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

/** The teacher Tom, who also manages courses, all at the place of their one role. */
function managesCourses() {
  const assignment = mockDb.roleAssignments.find((row) => row.userId === USER.rvTom)!;
  const role = mockDb.roles.find((row) => row.id === assignment.roleId)!;
  const permissions = [...role.permissions, "m30.course.manage"] as typeof role.permissions;
  mockDb.roles.push({ ...role, id: "role-918", permissions });
  assignment.roleId = "role-918";
  return assignment;
}

const call = (path: string, user: string) =>
  fetch(`http://localhost/api/v1${path}`, {
    headers: { [MOCK_HEADER.tenant]: riverside, [MOCK_HEADER.user]: user },
  });

async function idsOf(path: string, user: string) {
  const response = await call(`${path}?pageSize=100`, user);
  expect(response.status, path).toBe(200);
  return ((await response.json()) as { items: { id: string }[] }).items.map((row) => row.id).sort();
}

/** Courses of Riverside with a class at one campus. */
const spacesAt = (campusId: string) => {
  const classes = new Set(
    mockDb.classGroups.filter((row) => row.campusId === campusId).map((row) => row.id),
  );
  return mockDb.courseSpaces.filter(
    (row: CourseSpace) =>
      row.tenantId === riverside && row.classGroupIds.some((id) => classes.has(id)),
  );
};

it("shows a campus teacher the courses, homework and tests of that campus only", async () => {
  const north = spacesAt(CAMPUS.riversideNorth);
  const south = spacesAt(CAMPUS.riversideSouth);
  expect(north.length).toBeGreaterThan(0);
  expect(south.length).toBeGreaterThan(0);
  // Nobody teaches them: what is seen comes from the place of the right alone.
  for (const space of [...north, ...south]) space.staffProfileIds = [NOBODY];
  managesCourses();
  const northIds = new Set(north.map((space) => space.id));

  expect(await idsOf("/course-spaces", USER.rvTom)).toEqual([...northIds].sort());
  for (const [path, table] of [
    ["/assignments", mockDb.assignments],
    ["/online-tests", mockDb.onlineTests],
  ] as const) {
    const seen = await idsOf(path, USER.rvTom);
    const here = table.filter((row) => row.courseSpaceId && northIds.has(row.courseSpaceId));
    expect(seen, path).toEqual(here.map((row) => row.id).sort());
  }
  const far = mockDb.assignments.find((row) => south.some((s) => s.id === row.courseSpaceId))!;
  expect((await call(`/assignments/${far.id}`, USER.rvTom)).status).toBe(404);
  expect((await call(`/assignments/${far.id}/submissions`, USER.rvTom)).status).toBe(404);
  expect((await call(`/assignments/${far.id}`, USER.rvHelen)).status).toBe(200);
});

it("shows a teacher of one class the courses of that class only", async () => {
  const space = spacesAt(CAMPUS.riversideNorth)[0]!;
  const classGroupId = space.classGroupIds[0]!;
  for (const row of mockDb.courseSpaces) row.staffProfileIds = [NOBODY];
  managesCourses().scope = { kind: "class", targetId: classGroupId };
  const expected = mockDb.courseSpaces
    .filter((row) => row.classGroupIds.includes(classGroupId))
    .map((row) => row.id)
    .sort();
  expect(await idsOf("/course-spaces", USER.rvTom)).toEqual(expected);
});
