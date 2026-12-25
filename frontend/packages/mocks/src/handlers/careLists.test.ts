import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { CAMPUS, LEARNER, TENANT, USER } from "../fixtures";
import { server } from "../node";

/* Health, safeguarding, inclusion and early warning follow the place of the right (NEX-881), as the backend. */

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

const { riverside } = TENANT;
const RIGHTS = [
  "m17.attendance.mark",
  "m38.plan.manage",
  "m46.intervention.manage",
  "m61.health.read",
  "m61.health.record",
  "m61.medication.administer",
  "m62.behaviour.read",
  "m62.behaviour.record",
  "m62.counselling.manage",
  "m62.safeguarding.manage",
];

function call(path: string, user: string, body?: unknown, method = "POST") {
  return fetch(`http://localhost/api/v1${path}`, {
    method: body === undefined ? "GET" : method,
    headers: {
      [MOCK_HEADER.tenant]: riverside,
      [MOCK_HEADER.user]: user,
      "Content-Type": "application/json",
      "Idempotency-Key": crypto.randomUUID(),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function rows(path: string, user: string) {
  const response = await call(`${path}?pageSize=100`, user);
  expect(response.status, path).toBe(200);
  return ((await response.json()) as { items: Record<string, unknown>[] }).items;
}

/** Tom teaches at the north campus; here he holds every care right at one place. */
function widen(scope?: { kind: "class"; targetId: string }) {
  const assignment = mockDb.roleAssignments.find((row) => row.userId === USER.rvTom)!;
  const role = mockDb.roles.find((row) => row.id === assignment.roleId)!;
  expect(assignment.scope).toEqual({ kind: "campus", targetId: CAMPUS.riversideNorth });
  const permissions = [...new Set([...role.permissions, ...RIGHTS])] as typeof role.permissions;
  mockDb.roles.push({ ...role, id: "role-881", permissions });
  assignment.roleId = "role-881";
  if (scope) assignment.scope = scope;
}

const learnersOf = (campusId: string) =>
  new Set(
    mockDb.learners
      .filter((row) => row.tenantId === riverside && row.campusId === campusId)
      .map((row) => row.id),
  );

it("lists care records of learners at the own campus only", async () => {
  // Every table holds a row for a learner of each campus.
  mockDb.allergies.push({
    ...mockDb.allergies.find((row) => row.id === "al-rv-leo-peanut")!,
    id: "al-881",
    learnerId: LEARNER.rvElla,
  });
  mockDb.riskScores.push({
    ...mockDb.riskScores.find((row) => row.id === "rsk-rv-oliver-current")!,
    id: "rsk-881",
    learnerId: LEARNER.rvLeo,
  });
  widen();
  const north = learnersOf(CAMPUS.riversideNorth);
  for (const path of [
    "/allergies",
    "/immunisations",
    "/health-incidents",
    "/medication-orders",
    "/counselling-sessions",
    "/safeguarding-cases",
    "/risk-signals",
    "/risk-scores",
    "/engagement",
    "/interventions",
    "/support-plans",
  ]) {
    for (const row of await rows(path, USER.rvTom)) {
      expect(north.has(String(row["learnerId"])), `${path} ${String(row["id"])}`).toBe(true);
    }
  }
  const ids = async (path: string, user: string) =>
    (await rows(path, user)).map((row) => row["id"]);
  expect(await ids("/allergies", USER.rvTom)).toEqual(["al-881"]);
  expect(await ids("/allergies", USER.rvHelen)).toHaveLength(2);
  expect(await ids("/risk-scores", USER.rvTom)).not.toContain("rsk-881");
  expect(await ids("/risk-scores", USER.rvHelen)).toContain("rsk-881");
  expect(await ids("/clinic-visits", USER.rvTom)).toEqual(["cv-rv-oliver-storm"]);
  expect(await ids("/clinic-visits", USER.rvHelen)).toHaveLength(2);
  expect(await ids("/medication-administrations", USER.rvTom)).toEqual([]);
  expect(await ids("/medication-administrations", USER.rvHelen)).toHaveLength(2);
  // Ella (north) and Leo (south) quarrelled: Tom sees the incident without the name of Leo.
  const [incident] = await rows("/behaviour-incidents", USER.rvTom);
  expect(incident?.["learnerIds"]).toEqual([LEARNER.rvElla]);
  const whole = await rows("/behaviour-incidents", USER.rvHelen);
  expect(whole[0]?.["learnerIds"]).toHaveLength(2);
  // He still sees the point he gave to Leo, and none that others gave there.
  const points = await rows("/behaviour-points", USER.rvTom);
  const given = mockDb.behaviourPoints.filter((row) => row.learnerId === LEARNER.rvLeo);
  expect(points.map((row) => row["id"])).toContain("bp-rv-leo-late");
  expect(points.map((row) => row["id"])).not.toContain("bp-rv-leo-late-corrected");
  expect(given).toHaveLength(2);
});

it("answers a record of another campus as an unknown one", async () => {
  widen();
  for (const path of [
    "/clinic-visits/cv-rv-staff-headache",
    "/support-plans/spl-rv-reading",
    `/allergies?learnerId=${LEARNER.rvLeo}`,
    `/medication-orders?learnerId=${LEARNER.rvMia}`,
    "/medication-administrations?orderId=mo-rv-mia-inhaler",
    `/counselling-sessions?learnerId=${LEARNER.rvMia}`,
    `/safeguarding-cases?learnerId=${LEARNER.rvLeo}`,
    `/risk-scores?learnerId=${LEARNER.rvLeo}`,
  ]) {
    expect((await call(path, USER.rvTom)).status, path).toBe(404);
    expect((await call(path, USER.rvHelen)).status, path).toBe(200);
  }
});

it("refuses writes for a learner of another campus", async () => {
  widen();
  const today = new Date().toISOString().slice(0, 10);
  const at = new Date().toISOString();
  const shot = { vaccine: "MMR", doseNumber: 1, givenOn: "2026-01-05", source: "clinic" };
  const talk = { startsAt: at, durationMinutes: 30, mode: "phone", notes: null, followUpOn: null };
  const writes: [string, (learnerId: string) => object, number][] = [
    ["/immunisations", (learnerId) => ({ learnerId, ...shot, evidenceFileId: null }), 422],
    ["/counselling-sessions", (learnerId) => ({ learnerId, ...talk }), 404],
    [
      "/safeguarding-cases",
      (learnerId) => ({
        learnerId,
        category: "other",
        level: "concern",
        externalReferenceLast4: null,
      }),
      404,
    ],
    [
      "/interventions",
      (learnerId) => ({
        learnerId,
        riskScoreId: null,
        kind: "tutoring",
        title: "Extra help",
        plan: "",
        ownerStaffProfileId: "rp-rv-tom-staff",
        startOn: today,
        reviewOn: null,
      }),
      404,
    ],
  ];
  for (const [path, body, refused] of writes) {
    expect((await call(path, USER.rvTom, body(LEARNER.rvLeo))).status, path).toBe(refused);
    expect((await call(path, USER.rvTom, body(LEARNER.rvElla))).status, path).toBe(201);
  }
  const end = { endsOn: today };
  const path = "/medication-orders/mo-rv-mia-inhaler/end";
  expect((await call(path, USER.rvTom, end)).status).toBe(404);
});

it("lets a teacher of one class take the roll of that class only", async () => {
  const seat = mockDb.enrolments.find((row) => row.learnerId === LEARNER.rvElla)!;
  widen({ kind: "class", targetId: seat.classGroupId! });
  const other = mockDb.classGroups.find(
    (row) => row.tenantId === riverside && row.id !== seat.classGroupId,
  )!;
  const body = { date: "2026-10-20", timetableSlotId: null };
  const create = (classGroupId: string) =>
    call("/attendance-sessions", USER.rvTom, { ...body, classGroupId });
  expect((await create(other.id)).status).toBe(404);
  const made = await create(seat.classGroupId!);
  expect(made.status).toBe(201);
  const { id } = (await made.json()) as { id: string };
  const mark = { learnerId: LEARNER.rvElla, status: "present", minutesLate: null, note: null };
  expect((await call(`/attendance-sessions/${id}/marks`, USER.rvTom, mark)).status).toBe(201);
});
