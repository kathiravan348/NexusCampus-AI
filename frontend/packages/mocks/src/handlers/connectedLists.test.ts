import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { CAMPUS, TENANT, USER } from "../fixtures";
import { server } from "../node";

/* Transport, gate and trips follow the place of the right (NEX-882), as the backend. */

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

const RIGHTS = [
  "m52.transport.read",
  "m52.transport.manage",
  "m52.boarding.record",
  "m60.visitor.read",
  "m60.gate.record",
  "m60.pickup.verify",
  "m66.trips.read",
  "m66.trips.manage",
];
const mine = <T extends { tenantId: string }>(rows: readonly T[]) =>
  rows.filter((row) => row.tenantId === TENANT.riverside);

async function get(path: string, user: string) {
  const headers = { [MOCK_HEADER.tenant]: TENANT.riverside, [MOCK_HEADER.user]: user };
  const response = await fetch(`http://localhost/api/v1${path}`, { headers });
  const body = (await response.json()) as { items?: { id: string }[] };
  return { status: response.status, ids: (body.items ?? []).map((row) => row.id) };
}

it("shows staff of one campus nothing of another campus", async () => {
  const assignment = mockDb.roleAssignments.find((row) => row.userId === USER.rvTom)!;
  const role = mockDb.roles.find((row) => row.id === assignment.roleId)!;
  expect(assignment.scope).toEqual({ kind: "campus", targetId: CAMPUS.riversideNorth });
  const permissions = [...new Set([...role.permissions, ...RIGHTS])] as typeof role.permissions;
  mockDb.roles.push({ ...role, id: "role-882", permissions });
  assignment.roleId = "role-882";
  // Everything happens at the other campus, and Tom is not on any trip.
  const south = mine(mockDb.campuses).find((row) => row.id !== CAMPUS.riversideNorth)!.id;
  mockDb.transportRoutes = mockDb.transportRoutes.map((row) => ({ ...row, campusId: south }));
  mockDb.visitorPasses = mockDb.visitorPasses.map((row) => ({ ...row, campusId: south }));
  mockDb.gateLogEntries = mockDb.gateLogEntries.map((row) => ({ ...row, campusId: south }));
  mockDb.learners = mockDb.learners.map((row) => ({ ...row, campusId: south }));
  mockDb.trips = mockDb.trips.map((row) => ({
    ...row,
    campusId: south,
    leaderStaffProfileId: "rp-rv-helen-staff",
    staffStaffProfileIds: [],
  }));

  for (const path of [
    "/stop-assignments",
    "/boarding-scans",
    "/delay-alerts",
    "/route-suggestions",
    "/visitor-passes",
    "/gate-log",
    "/trips",
    "/trip-consents",
    "/trip-payments",
    "/trip-ai-drafts",
  ]) {
    expect((await get(path, USER.rvTom)).ids, path).toEqual([]);
    expect((await get(path, USER.rvHelen)).ids.length, path).toBeGreaterThan(0);
  }
  // Somebody who may not enter is known at every gate; a restriction of a learner stays with the learner.
  const barred = mine(mockDb.gateRestrictions).filter((row) => row.learnerId === null);
  expect((await get("/gate-restrictions", USER.rvTom)).ids).toEqual(barred.map((row) => row.id));

  for (const path of [
    `/visitor-passes/${mine(mockDb.visitorPasses)[0]!.id}`,
    `/gate-log/${mine(mockDb.gateLogEntries)[0]!.id}`,
    `/gate-log?campusId=${south}`,
    `/transport-trips/${mine(mockDb.transportTrips)[0]!.id}/positions`,
    `/trip-versions?tripId=${mine(mockDb.trips)[0]!.id}`,
  ]) {
    expect((await get(path, USER.rvTom)).status, path).toBe(404);
    expect((await get(path, USER.rvHelen)).status, path).toBe(200);
  }
});
