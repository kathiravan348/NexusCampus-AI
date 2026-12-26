import { DayAwaySchema, LeaveRequestSchema, pageSchema } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { server } from "../node";

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

const day = (from: number) => new Date(Date.now() + from * 86_400_000).toISOString().slice(0, 10);

function call(userId: string, path: string, body?: unknown) {
  const user = mockDb.users.find((row) => row.id === userId)!;
  return fetch(`http://localhost/api/v1${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      [MOCK_HEADER.tenant]: user.tenantId,
      [MOCK_HEADER.user]: userId,
      "Content-Type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

/** A guardian who is not staff, their child, and someone who may decide and is not family. */
function people() {
  const staff = new Set(
    mockDb.roleProfiles.filter((row) => row.kind === "staff").map((row) => row.personId),
  );
  for (const link of mockDb.guardianLinks) {
    const learner = mockDb.learners.find((row) => row.personId === link.learnerPersonId);
    const family = mockDb.users.find((row) => row.personId === link.guardianPersonId);
    if (!learner || !family || staff.has(family.personId)) continue;
    const session = mockDb.attendanceSessions.find((row) =>
      mockDb.enrolments.some(
        (item) => item.learnerId === learner.id && item.classGroupId === row.classGroupId,
      ),
    );
    if (!session) continue;
    const roles = new Set(
      mockDb.roles
        .filter((row) => row.permissions.includes("m17.leave.decide"))
        .map((row) => row.id),
    );
    const boss = mockDb.users.find(
      (user) =>
        user.tenantId === learner.tenantId &&
        staff.has(user.personId) &&
        mockDb.roleAssignments.some((row) => row.userId === user.id && roles.has(row.roleId)),
    );
    if (boss) return { family, learner, boss, session };
  }
  throw new Error("The demo has no family");
}

describe("learner leave", () => {
  it("goes from the family to the decision and into the roll call", async () => {
    const { family, learner, boss, session } = people();
    mockDb.leaveRequests.length = 0;
    const input = { learnerId: learner.id, from: day(20), to: day(21), reason: "A family day" };
    const made = await call(family.id, "/leave-requests", input);
    expect(made.status).toBe(201);
    const row = LeaveRequestSchema.parse(await made.json());
    expect((await call(family.id, "/leave-requests", input)).status).toBe(409);
    expect((await call(family.id, `/leave-requests/${row.id}/decision`, {})).status).toBe(403);

    const decide = `/leave-requests/${row.id}/decision`;
    expect((await call(boss.id, decide, { decision: "approved" })).status).toBe(200);
    expect((await call(boss.id, decide, { decision: "rejected" })).status).toBe(409);
    expect((await call(family.id, `/leave-requests/${row.id}/cancel`, {})).status).toBe(409);
    const waiting = await (await call(boss.id, "/leave-requests?waiting=true")).json();
    expect(pageSchema(LeaveRequestSchema).parse(waiting).total).toBe(0);

    session.date = input.from;
    const away = await (await call(boss.id, `/attendance-sessions/${session.id}/days-away`)).json();
    expect(pageSchema(DayAwaySchema).parse(away).items).toContainEqual({
      learnerId: learner.id,
      suggestedStatus: "on_leave",
    });
  });

  it("refuses staff, other children and days out of reach", async () => {
    const { family, learner, boss } = people();
    mockDb.leaveRequests.length = 0;
    const input = { learnerId: learner.id, from: day(20), to: day(21), reason: "A family day" };
    const status = async (user: string, change: object) =>
      (await call(user, "/leave-requests", { ...input, ...change })).status;
    expect(await status(boss.id, {})).toBe(403);
    expect(await status(family.id, { learnerId: "somebody" })).toBe(404);
    expect(await status(family.id, { to: day(19) })).toBe(400);
    expect(await status(family.id, { from: day(-9) })).toBe(400);
    expect(await status(family.id, { to: day(80) })).toBe(400);
    expect(mockDb.leaveRequests).toHaveLength(0);
  });
});
