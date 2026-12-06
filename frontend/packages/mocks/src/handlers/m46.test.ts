import {
  EngagementSnapshotSchema,
  InterventionSchema,
  RiskScoreSchema,
  pageSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, USER } from "../fixtures";
import { DEMO_NOW } from "../fixtures/compliance";
import { roleId, type SystemRoleKey } from "../fixtures/ids";
import { server } from "../node";
import type { Parser } from "./route";

const tenant = TENANT.riverside;
const demoNowMs = Date.parse(DEMO_NOW);

function get(path: string, userId: string = USER.rvHelen, tenantId: string = tenant) {
  return fetch(`http://localhost/api/v1${path}`, {
    headers: { [MOCK_HEADER.tenant]: tenantId, [MOCK_HEADER.user]: userId },
  });
}

function send(path: string, body: unknown, key = "m46-test", method = "POST") {
  return fetch(`http://localhost/api/v1${path}`, {
    method,
    headers: {
      [MOCK_HEADER.tenant]: tenant,
      [MOCK_HEADER.user]: USER.rvHelen,
      "Content-Type": "application/json",
      "Idempotency-Key": key,
    },
    body: JSON.stringify(body),
  });
}

function writeFixture() {
  const rows = riverside();
  const { ownerStaffProfileId } = rows.intervention;
  const staff = mockDb.roleProfiles.find((row) => row.id === ownerStaffProfileId)!;
  const viewer = mockDb.users.find((row) => row.id === USER.rvHelen)!;
  viewer.personId = staff.personId;
  staff.effectiveFrom = "2000-01-01";
  staff.effectiveTo = null;
  rows.activeScore.computedAt = "2000-01-01T00:00:00Z";
  Object.assign(rows.activeScore, { status: "open", reviewedAt: null, reviewNote: null });
  rows.activeScore.reviewedByStaffProfileId = null;
  return { ...rows, staff, viewer, review: `/risk-scores/${rows.activeScore.id}/review` };
}

async function expectPrivate422(response: Response, field: string, privateText: string) {
  expect(response.status).toBe(422);
  const body: unknown = await response.json();
  expect(JSON.stringify(body)).not.toContain(privateText);
  expect(body).toMatchObject({
    error: { code: "invalid_request", details: [{ path: field }] },
  });
}

function signInAs(personId: string, role: SystemRoleKey) {
  const user = mockDb.users.find((row) => row.id === USER.rvHelen)!;
  user.personId = personId;
  const assignment = mockDb.roleAssignments.find((row) => row.userId === user.id)!;
  mockDb.roleAssignments = mockDb.roleAssignments.filter((row) => row.userId !== user.id);
  mockDb.roleAssignments.push({ ...assignment, roleId: roleId(tenant, role) });
}

function riverside() {
  const snapshots = mockDb.engagementSnapshots.filter((row) => row.tenantId === tenant);
  const scores = mockDb.riskScores.filter((row) => row.tenantId === tenant);
  const activeScores = scores.filter((row) => Date.parse(row.validUntil) >= demoNowMs);
  const activeScore = activeScores[0]!;
  const expiredScore = scores.find((row) => Date.parse(row.validUntil) < demoNowMs)!;
  const oliverSnapshot = snapshots.find((row) => row.learnerId === activeScore.learnerId)!;
  const miaSnapshot = snapshots.find((row) => row.learnerId !== activeScore.learnerId)!;
  const intervention = mockDb.interventions.find((row) => row.tenantId === tenant)!;
  return {
    snapshots,
    activeScores,
    activeScore,
    expiredScore,
    oliverSnapshot,
    miaSnapshot,
    intervention,
  };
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

describe("M46 read handlers", () => {
  it("serves all M46 endpoints to an admin and hides expired risk scores", async () => {
    const { snapshots, activeScores, activeScore, expiredScore, oliverSnapshot, intervention } =
      riverside();
    const engagement = await parse(await get("/engagement"), pageSchema(EngagementSnapshotSchema));
    expect(engagement.items).toEqual(snapshots);
    const byLearner = await parse(
      await get(`/engagement?learnerId=${oliverSnapshot.learnerId}`),
      pageSchema(EngagementSnapshotSchema),
    );
    expect(byLearner.items).toEqual([oliverSnapshot]);

    const scores = await parse(await get("/risk-scores"), pageSchema(RiskScoreSchema));
    expect(scores.items).toEqual(activeScores);
    expect(scores.items.some((row) => row.id === expiredScore.id)).toBe(false);

    const lowScores = await parse(await get("/risk-scores?level=low"), pageSchema(RiskScoreSchema));
    expect(lowScores.items).toEqual(activeScores);
    const highScores = await parse(
      await get("/risk-scores?level=high"),
      pageSchema(RiskScoreSchema),
    );
    expect(highScores.items).toEqual([]);
    const invalidLevel = await get("/risk-scores?level=critical");
    expect(invalidLevel.status).toBe(400);
    expect(await invalidLevel.json()).toMatchObject({ error: { code: "invalid_request" } });

    expect(await parse(await get(`/risk-scores/${activeScore.id}`), RiskScoreSchema)).toEqual(
      activeScore,
    );
    expect((await get(`/risk-scores/${expiredScore.id}`)).status).toBe(404);

    const interventions = await parse(await get("/interventions"), pageSchema(InterventionSchema));
    expect(interventions.items).toEqual([intervention]);
    const byInterventionLearner = await parse(
      await get(`/interventions?learnerId=${intervention.learnerId}`),
      pageSchema(InterventionSchema),
    );
    expect(byInterventionLearner.items).toEqual([intervention]);
  });

  it("limits a teacher to learners of their own course spaces", async () => {
    const { activeScores, activeScore, expiredScore, oliverSnapshot, miaSnapshot, intervention } =
      riverside();
    const miaScore = {
      ...activeScore,
      id: "rsk-rv-mia-high",
      learnerId: miaSnapshot.learnerId,
      level: "high" as const,
    };
    mockDb.riskScores.push(miaScore);

    const tomProfile = mockDb.roleProfiles.find(
      (row) => row.id === intervention.ownerStaffProfileId,
    )!;
    signInAs(tomProfile.personId, "teacher");

    const engagement = await parse(await get("/engagement"), pageSchema(EngagementSnapshotSchema));
    expect(engagement.items).toEqual([oliverSnapshot]);
    expect((await get(`/engagement?learnerId=${miaSnapshot.learnerId}`)).status).toBe(404);

    const scores = await parse(await get("/risk-scores"), pageSchema(RiskScoreSchema));
    expect(scores.items).toEqual(activeScores);
    expect((await get(`/risk-scores?learnerId=${miaSnapshot.learnerId}`)).status).toBe(404);
    expect((await get(`/risk-scores/${miaScore.id}`)).status).toBe(404);
    expect((await get(`/risk-scores/${expiredScore.id}`)).status).toBe(404);

    const interventions = await parse(await get("/interventions"), pageSchema(InterventionSchema));
    expect(interventions.items).toEqual([intervention]);
    expect((await get(`/interventions?learnerId=${miaSnapshot.learnerId}`)).status).toBe(404);
  });

  it("denies learners and guardians on every M46 endpoint", async () => {
    const { activeScore } = riverside();
    const learner = mockDb.learners.find((row) => row.id === activeScore.learnerId)!;
    const routes = [
      "/engagement",
      "/risk-scores",
      `/risk-scores/${activeScore.id}`,
      "/interventions",
    ];
    for (const role of ["learner", "guardian"] as const) {
      signInAs(learner.personId, role);
      for (const route of routes) {
        const res = await get(route);
        expect(res.status).toBe(403);
        expect(await res.json()).toMatchObject({ error: { code: "forbidden" } });
      }
    }
  });

  it("returns 404 for foreign learner and risk score IDs", async () => {
    const { activeScore, oliverSnapshot, intervention } = riverside();
    for (const route of [
      `/engagement?learnerId=${oliverSnapshot.learnerId}`,
      `/risk-scores?learnerId=${activeScore.learnerId}`,
      `/risk-scores/${activeScore.id}`,
      `/interventions?learnerId=${intervention.learnerId}`,
    ]) {
      expect((await get(route, USER.lsPriya, TENANT.littleSteps)).status).toBe(404);
    }
  });

  it("requires M46 permission and module entitlement", async () => {
    mockDb.roleAssignments = mockDb.roleAssignments.filter((row) => row.userId !== USER.rvHelen);
    const forbidden = await get("/risk-scores");
    expect(forbidden.status).toBe(403);
    expect(await forbidden.json()).toMatchObject({ error: { code: "forbidden" } });

    resetMockDb();
    mockDb.entitlements = mockDb.entitlements.filter(
      (row) => row.tenantId !== tenant || row.moduleId !== "M46",
    );
    const disabled = await get("/risk-scores");
    expect(disabled.status).toBe(403);
    expect(await disabled.json()).toMatchObject({ error: { code: "module_disabled" } });
  });
});

describe("M46 write handlers", () => {
  it.each(["confirmed", "dismissed"] as const)("lets a teacher mark a score %s", async (status) => {
    const { staff, review } = writeFixture();
    signInAs(staff.personId, "teacher");
    const input = { status, reviewNote: status === "dismissed" ? "Checked the attendance." : null };
    const saved = await parse(await send(review, input), RiskScoreSchema);
    expect(saved).toMatchObject({ ...input, reviewedByStaffProfileId: staff.id });
    expect(await parse(await send(review, { status: "open" }), RiskScoreSchema)).toEqual(saved);
    expect((await send(review, input, "another-key")).status).toBe(409);
  });

  it("checks write access before the idempotency header or body", async () => {
    const { activeScore, miaSnapshot, staff, viewer, review } = writeFixture();
    const learner = mockDb.learners.find((row) => row.id === activeScore.learnerId)!;
    viewer.personId = learner.personId;
    expect((await send(review, {}, "")).status).toBe(403);
    for (const role of ["learner", "guardian"] as const) {
      signInAs(learner.personId, role);
      expect((await send(review, {}, "")).status).toBe(403);
    }
    signInAs(staff.personId, "teacher");
    mockDb.riskScores.push({ ...activeScore, id: "other-score", learnerId: miaSnapshot.learnerId });
    expect((await send("/risk-scores/other-score/review", {}, "")).status).toBe(404);
    expect((await send(review, {}, "")).status).toBe(400);
    expect((await send("/interventions", {}, "")).status).toBe(403);
    mockDb.entitlements = mockDb.entitlements.filter(
      (row) => row.tenantId !== tenant || row.moduleId !== "M46",
    );
    const disabled = await send(review, {}, "");
    expect(disabled.status).toBe(403);
    expect(await disabled.json()).toMatchObject({ error: { code: "module_disabled" } });
  });

  it("creates and completes an intervention once, with or without an attached score", async () => {
    const { activeScore, expiredScore, staff, review } = writeFixture();
    const privateText = "Private note for the support team";
    expect((await send(`/risk-scores/${expiredScore.id}/review`, {})).status).toBe(409);
    await expectPrivate422(
      await send(review, { status: "dismissed", reviewNote: { text: privateText } }),
      "reviewNote",
      privateText,
    );
    expect((await send(review, { status: "dismissed", reviewNote: null })).status).toBe(422);
    const input = {
      learnerId: activeScore.learnerId,
      riskScoreId: activeScore.id,
      kind: "meeting",
      title: "Check-in",
      plan: privateText,
      ownerStaffProfileId: staff.id,
      startOn: "2026-11-29",
      reviewOn: null,
    };
    await expectPrivate422(
      await send("/interventions", { ...input, riskScoreId: expiredScore.id }),
      "riskScoreId",
      privateText,
    );
    await expectPrivate422(
      await send("/interventions", { ...input, ownerStaffProfileId: "unknown-staff" }),
      "ownerStaffProfileId",
      privateText,
    );
    const created = await send("/interventions", input);
    expect(created.status).toBe(201);
    const saved = InterventionSchema.parse(await created.json());
    expect(saved).toMatchObject({ ...input, status: "planned", createdByStaffProfileId: staff.id });
    expect(await parse(await send("/interventions", input), InterventionSchema)).toEqual(saved);
    const unlinked = await send("/interventions", { ...input, riskScoreId: null }, "unlinked");
    expect(unlinked.status).toBe(201);
    expect(mockDb.interventions.filter((row) => row.tenantId === tenant)).toHaveLength(3);
    const path = `/interventions/${saved.id}`;
    const update = { status: "completed", reviewOn: null, outcome: privateText };
    await expectPrivate422(
      await send(path, { ...update, outcome: { text: privateText } }, "complete", "PATCH"),
      "outcome",
      privateText,
    );
    expect((await send(path, { ...update, outcome: null }, "complete", "PATCH")).status).toBe(422);
    const response = await send(path, update, "complete", "PATCH");
    const completed = await parse(response, InterventionSchema);
    expect(completed).toMatchObject(update);
    expect(
      await parse(
        await send(path, { ...update, outcome: "Changed", status: "planned" }, "complete", "PATCH"),
        InterventionSchema,
      ),
    ).toEqual(completed);
    expect((await send(path, update, "new-key", "PATCH")).status).toBe(409);
  });
});
