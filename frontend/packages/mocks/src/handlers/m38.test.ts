import {
  AccommodationSchema,
  GoalProgressSchema,
  SupportGoalSchema,
  SupportPlanSchema,
  SupportSessionSchema,
  pageSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { LEARNER, PERSON, SUPPORT_PLAN, TENANT, USER } from "../fixtures";
import { roleId, type SystemRoleKey } from "../fixtures/ids";
import { server } from "../node";
import type { Parser } from "./route";

const tenant = TENANT.riverside;

function get(path: string, userId: string = USER.rvHelen, tenantId: string = tenant) {
  return fetch(`http://localhost/api/v1${path}`, {
    headers: { [MOCK_HEADER.tenant]: tenantId, [MOCK_HEADER.user]: userId },
  });
}

function signInAs(personId: string, role: SystemRoleKey) {
  const user = mockDb.users.find((row) => row.id === USER.rvHelen)!;
  user.personId = personId;
  const assignment = mockDb.roleAssignments.find((row) => row.userId === user.id)!;
  mockDb.roleAssignments = mockDb.roleAssignments.filter((row) => row.userId !== user.id);
  mockDb.roleAssignments.push({ ...assignment, roleId: roleId(tenant, role) });
}

async function parse<T>(response: Response, schema: Parser<T>): Promise<T> {
  expect(response.status).toBe(200);
  return schema.parse(await response.json());
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M38 read handlers", () => {
  it("serves all M38 endpoints to an admin with m38.plan.manage", async () => {
    const rvPlans = mockDb.supportPlans.filter((row) => row.tenantId === tenant);
    const reading = rvPlans.find((row) => row.id === SUPPORT_PLAN.rvReading)!;

    const plans = await parse(await get("/support-plans"), pageSchema(SupportPlanSchema));
    expect(plans.items).toEqual(rvPlans);

    const byLearner = await parse(
      await get(`/support-plans?learnerId=${LEARNER.rvMia}`),
      pageSchema(SupportPlanSchema),
    );
    expect(byLearner.items).toEqual([reading]);

    expect(await parse(await get(`/support-plans/${reading.id}`), SupportPlanSchema)).toEqual(
      reading,
    );

    const goals = await parse(
      await get(`/support-plans/${reading.id}/goals`),
      pageSchema(SupportGoalSchema),
    );
    expect(goals.items).toEqual(mockDb.supportGoals.filter((row) => row.planId === reading.id));

    const accommodations = await parse(
      await get(`/support-plans/${reading.id}/accommodations`),
      pageSchema(AccommodationSchema),
    );
    expect(accommodations.items).toEqual(
      mockDb.accommodations.filter((row) => row.planId === reading.id),
    );

    const sessions = await parse(
      await get(`/support-plans/${reading.id}/sessions`),
      pageSchema(SupportSessionSchema),
    );
    expect(sessions.items).toEqual(
      mockDb.supportSessions.filter((row) => row.planId === reading.id),
    );

    const goalIds = new Set(goals.items.map((row) => row.id));
    const progress = await parse(
      await get(`/support-plans/${reading.id}/progress`),
      pageSchema(GoalProgressSchema),
    );
    expect(progress.items).toEqual(mockDb.goalProgress.filter((row) => goalIds.has(row.goalId)));
  });

  it("limits a teacher to plans where they are coordinator or team member", async () => {
    const reading = mockDb.supportPlans.find((row) => row.id === SUPPORT_PLAN.rvReading)!;
    signInAs(PERSON.rvAmira, "teacher");

    const plans = await parse(await get("/support-plans"), pageSchema(SupportPlanSchema));
    expect(plans.items).toEqual([reading]);
    expect(await parse(await get(`/support-plans/${reading.id}`), SupportPlanSchema)).toEqual(
      reading,
    );

    for (const route of [
      `/support-plans?learnerId=${LEARNER.rvElla}`,
      `/support-plans/${SUPPORT_PLAN.rvReview}`,
      `/support-plans/${SUPPORT_PLAN.rvReview}/goals`,
      `/support-plans/${SUPPORT_PLAN.rvReview}/accommodations`,
      `/support-plans/${SUPPORT_PLAN.rvReview}/sessions`,
      `/support-plans/${SUPPORT_PLAN.rvReview}/progress`,
    ]) {
      expect((await get(route)).status).toBe(404);
    }

    // Team member (not coordinator) on rvReading, coordinator on rvReview.
    signInAs(PERSON.rvHelen, "teacher");
    const teamPlans = await parse(await get("/support-plans"), pageSchema(SupportPlanSchema));
    expect(teamPlans.items.map((row) => row.id)).toEqual([
      SUPPORT_PLAN.rvReading,
      SUPPORT_PLAN.rvReview,
    ]);
  });

  it("denies learners and guardians on every M38 endpoint", async () => {
    const routes = [
      "/support-plans",
      `/support-plans/${SUPPORT_PLAN.rvReading}`,
      `/support-plans/${SUPPORT_PLAN.rvReading}/goals`,
      `/support-plans/${SUPPORT_PLAN.rvReading}/accommodations`,
      `/support-plans/${SUPPORT_PLAN.rvReading}/sessions`,
      `/support-plans/${SUPPORT_PLAN.rvReading}/progress`,
    ];
    for (const role of ["learner", "guardian"] as const) {
      signInAs(PERSON.rvMia, role);
      for (const route of routes) {
        const res = await get(route);
        expect(res.status).toBe(403);
        expect(await res.json()).toMatchObject({ error: { code: "forbidden" } });
      }
    }
  });

  it("returns 404 for another tenant's learner and support plan IDs", async () => {
    for (const route of [
      `/support-plans?learnerId=${LEARNER.nbJordan}`,
      `/support-plans/${SUPPORT_PLAN.nbAccess}`,
      `/support-plans/${SUPPORT_PLAN.nbAccess}/goals`,
      `/support-plans/${SUPPORT_PLAN.nbAccess}/accommodations`,
      `/support-plans/${SUPPORT_PLAN.nbAccess}/sessions`,
      `/support-plans/${SUPPORT_PLAN.nbAccess}/progress`,
    ]) {
      expect((await get(route)).status).toBe(404);
    }
  });

  it("requires M38 permission and module entitlement", async () => {
    mockDb.roleAssignments = mockDb.roleAssignments.filter((row) => row.userId !== USER.rvHelen);
    const forbidden = await get("/support-plans");
    expect(forbidden.status).toBe(403);
    expect(await forbidden.json()).toMatchObject({ error: { code: "forbidden" } });

    resetMockDb();
    mockDb.entitlements = mockDb.entitlements.filter(
      (row) => row.tenantId !== tenant || row.moduleId !== "M38",
    );
    const disabled = await get("/support-plans");
    expect(disabled.status).toBe(403);
    expect(await disabled.json()).toMatchObject({ error: { code: "module_disabled" } });
  });
});

const sessionsRoute = (planId: string) => `/support-plans/${planId}/sessions`;
const progressRoute = (planId: string, goalId: string) =>
  `/support-plans/${planId}/goals/${goalId}/progress`;
const readingPlan = () => mockDb.supportPlans.find((row) => row.id === SUPPORT_PLAN.rvReading)!;
const readingGoal = () => mockDb.supportGoals.find((row) => row.planId === SUPPORT_PLAN.rvReading)!;

function post(path: string, body: unknown, key: string | null = "support-write") {
  return fetch(`http://localhost/api/v1${path}`, {
    method: "POST",
    headers: {
      [MOCK_HEADER.tenant]: tenant,
      [MOCK_HEADER.user]: USER.rvHelen,
      "Content-Type": "application/json",
      ...(key === null ? {} : { "Idempotency-Key": key }),
    },
    body: JSON.stringify(body),
  });
}

describe("M38 support record writes", () => {
  it.each(["coordinator", "manager"])("records and replays both writes for a %s", async (actor) => {
    const plan = readingPlan();
    const goal = readingGoal();
    if (actor === "coordinator") signInAs(PERSON.rvAmira, "teacher");
    else plan.teamStaffProfileIds = [plan.coordinatorStaffProfileId];
    const user = mockDb.users.find((row) => row.id === USER.rvHelen)!;
    const staff = mockDb.roleProfiles.find(
      (row) => row.tenantId === tenant && row.kind === "staff" && row.personId === user.personId,
    )!;
    const sessionRoute = sessionsRoute(plan.id);
    const goalRoute = progressRoute(plan.id, goal.id);
    const sessionInput = { goalId: goal.id, date: plan.startOn, minutes: 30, note: null };
    const progressInput = { recordedOn: plan.startOn, rating: "progressing", note: null };

    const sessionsBefore = mockDb.supportSessions.length;
    const [sessionResponse, otherResponse] = await Promise.all([
      post(sessionRoute, sessionInput),
      post(sessionRoute, sessionInput),
    ]);
    const created = sessionResponse.status === 201 ? sessionResponse : otherResponse;
    const replay = sessionResponse.status === 200 ? sessionResponse : otherResponse;
    expect(created.status).toBe(201);
    const session = SupportSessionSchema.parse(await created.json());
    expect(session).toMatchObject({
      ...sessionInput,
      tenantId: tenant,
      planId: plan.id,
      deliveredByStaffProfileId: staff.id,
    });
    expect(await parse(replay, SupportSessionSchema)).toEqual(session);
    expect(mockDb.supportSessions).toHaveLength(sessionsBefore + 1);

    const progressBefore = mockDb.goalProgress.length;
    const response = await post(goalRoute, progressInput);
    expect(response.status).toBe(201);
    const progress = GoalProgressSchema.parse(await response.json());
    expect(progress).toMatchObject({
      ...progressInput,
      tenantId: tenant,
      goalId: goal.id,
      recordedByStaffProfileId: staff.id,
    });
    expect(await parse(await post(goalRoute, progressInput), GoalProgressSchema)).toEqual(progress);
    expect(mockDb.goalProgress).toHaveLength(progressBefore + 1);
  });

  it("applies the shared deny order before validating the body", async () => {
    const routes = [sessionsRoute, (planId: string) => progressRoute(planId, readingGoal().id)];
    for (const route of routes) {
      resetMockDb();
      const plan = readingPlan();
      const path = route(plan.id);
      expect((await post(route(SUPPORT_PLAN.nbAccess), {}, null)).status).toBe(404);
      for (const status of ["closed", "draft"] as const) {
        plan.status = status;
        expect((await post(path, {}, null)).status).toBe(400);
        expect((await post(path, {})).status).toBe(409);
      }
      signInAs(PERSON.rvAmira, "teacher");
      expect((await post(route(SUPPORT_PLAN.rvReview), {}, null)).status).toBe(404);
      for (const role of ["learner", "guardian"] as const) {
        signInAs(PERSON.rvMia, role);
        expect((await post(path, {}, null)).status).toBe(403);
        const assignedRole = mockDb.roles.find((row) => row.id === roleId(tenant, role))!;
        assignedRole.permissions = [...assignedRole.permissions, "m38.plan.read"];
        expect((await post(path, {}, null)).status).toBe(403);
      }
      mockDb.entitlements = mockDb.entitlements.filter(
        (row) => row.tenantId !== tenant || row.moduleId !== "M38",
      );
      const disabled = await post(path, {}, null);
      expect(disabled.status).toBe(403);
      expect(await disabled.json()).toMatchObject({ error: { code: "module_disabled" } });
    }
  });

  it("validates goals and date bounds without exposing notes in errors", async () => {
    const plan = readingPlan();
    const goal = readingGoal();
    const otherGoal = mockDb.supportGoals.find((row) => row.planId !== plan.id)!;
    const note = "Private test note";
    const session = { date: plan.startOn, minutes: 30, note, goalId: null };
    const progress = { recordedOn: plan.startOn, rating: "emerging", note };
    const sessionPath = sessionsRoute(plan.id);
    const progressPath = progressRoute(plan.id, goal.id);
    expect((await post(progressRoute(plan.id, otherGoal.id), progress)).status).toBe(404);
    goal.status = "discontinued";
    expect((await post(progressPath, progress)).status).toBe(409);
    const inactiveGoal = await post(sessionPath, { ...session, goalId: goal.id });
    expect(inactiveGoal.status).toBe(422);
    goal.status = "active";
    for (const [response, path] of [
      [await post(sessionPath, { ...session, goalId: otherGoal.id }), "goalId"],
      [await post(sessionPath, { ...session, date: "9999-12-31" }), "date"],
      [await post(sessionPath, { ...session, minutes: 0 }), "minutes"],
      [await post(progressPath, { ...progress, recordedOn: "2000-01-01" }), "recordedOn"],
      [await post(progressPath, { ...progress, recordedOn: "9999-12-31" }), "recordedOn"],
      [await post(progressPath, { ...progress, rating: note }), "rating"],
    ] as const) {
      expect(response.status).toBe(422);
      const body = await response.text();
      expect(body).not.toContain(note);
      expect(JSON.parse(body)).toMatchObject({
        error: { details: [{ path, message: "Invalid support record field" }] },
      });
    }
    expect((await post(sessionPath, session)).status).toBe(201);
  });
});

describe("M38 dates in the institution's time zone (NEX-279)", () => {
  it("accepts the local today just after midnight in London and still refuses tomorrow", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-09-20T23:30:00Z"));
    try {
      signInAs(PERSON.rvAmira, "teacher");
      const plan = readingPlan();
      const goal = readingGoal();
      const session = (date: string, key: string) =>
        post(sessionsRoute(plan.id), { goalId: null, date, minutes: 20, note: null }, key);
      const progress = (recordedOn: string, key: string) =>
        post(progressRoute(plan.id, goal.id), { recordedOn, rating: "emerging", note: null }, key);

      expect((await session("2026-09-21", "tz-session-today")).status).toBe(201);
      const tomorrow = await session("2026-09-22", "tz-session-tomorrow");
      expect(tomorrow.status).toBe(422);
      expect(await tomorrow.json()).toMatchObject({ error: { details: [{ path: "date" }] } });

      expect((await progress("2026-09-21", "tz-progress-today")).status).toBe(201);
      const late = await progress("2026-09-22", "tz-progress-tomorrow");
      expect(late.status).toBe(422);
      expect(await late.json()).toMatchObject({ error: { details: [{ path: "recordedOn" }] } });
    } finally {
      vi.useRealTimers();
    }
  });
});
