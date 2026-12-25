import {
  ApiErrorSchema,
  RehearsalSchema,
  RolloverClassesSchema,
  RolloverRunSchema,
  RunListSchema,
  type RolloverRun,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, USER } from "../fixtures";
import { server } from "../node";

beforeAll(() => server.listen());
beforeEach(() => resetMockDb());
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const call = (method: string, path: string, body?: unknown, user: string = USER.lsPriya) =>
  fetch(`http://localhost/api/v1/rollover-runs${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      [MOCK_HEADER.tenant]: TENANT.littleSteps,
      [MOCK_HEADER.user]: user,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const reason = async (response: Response) =>
  ApiErrorSchema.parse(await response.json()).error.details?.[0]?.path;
const run = (): RolloverRun =>
  mockDb.rolloverRuns.find((row) => row.tenantId === TENANT.littleSteps)!;
const counts = async () =>
  RolloverClassesSchema.parse(await (await call("GET", `/${run().id}/classes`)).json());

it("blocks a stale confirm, updates the run, moves the learners and restores them exactly", async () => {
  const { id } = run();
  await call("POST", `/${id}/refresh`);
  const rows = mockDb.promotionDecisions.filter((row) => row.runId === id);
  const [first, second] = rows;
  const many = { action: "graduate", toClassGroupId: null, reasonKey: null };
  const both = { ...many, decisionIds: [first!.id, second!.id] };
  expect((await call("POST", `/${id}/decisions/change`, both, USER.lsArjun)).status).toBe(403);
  expect(
    (await call("POST", `/${id}/decisions/change`, { ...both, decisionIds: ["none"] })).status,
  ).toBe(404);
  expect(await (await call("POST", `/${id}/decisions/change`, both)).json()).toEqual({
    changed: 2,
  });

  const gone = mockDb.enrolments.find(
    (row) => row.learnerId === second!.learnerId && row.status === "active",
  )!;
  gone.status = "withdrawn";
  expect((await counts()).changedSince).toBe(1);
  expect(await reason(await call("POST", `/${id}/confirm`))).toBe("decisions");
  expect((await call("POST", `/${id}/refresh`)).status).toBe(200);
  expect([first!.action, second!.action]).toEqual(["graduate", "skip"]);

  const before = structuredClone({ enrolments: mockDb.enrolments, learners: mockDb.learners });
  expect((await call("POST", `/${id}/confirm`)).status).toBe(200);
  const learner = mockDb.learners.find((row) => row.id === first!.learnerId)!;
  expect(learner.status).toBe("graduated");
  learner.status = "alumni";
  expect(await reason(await call("POST", `/${id}/rollback`))).toBe("learners");
  learner.status = "graduated";
  expect((await call("POST", `/${id}/rollback`)).status).toBe(200);
  expect({ enrolments: mockDb.enrolments, learners: mockDb.learners }).toEqual(before);
});

it("discards a dry run so that a new one can start, only for a later year", async () => {
  const old = run();
  const { institutionId, fromAcademicYearId, toAcademicYearId } = old;
  const input = { institutionId, fromAcademicYearId, toAcademicYearId, carryForwardFees: false };
  const discarded = await call("POST", `/${old.id}/discard`);
  expect(RolloverRunSchema.parse(await discarded.json()).status).toBe("discarded");
  expect(await reason(await call("POST", `/${old.id}/confirm`))).toBe("status");
  const turned = {
    ...input,
    fromAcademicYearId: toAcademicYearId,
    toAcademicYearId: fromAcademicYearId,
  };
  expect(await reason(await call("POST", "", turned))).toBe("toAcademicYearId");
  expect((await call("POST", "", input)).status).toBe(201);
});

it("rehearses a dry run by module and prints lists with names, within the viewer's rights", async () => {
  const { id } = run();
  await call("POST", `/${id}/refresh`);
  const checks = async () =>
    Object.fromEntries(
      RehearsalSchema.parse(await (await call("GET", `/${id}/rehearsal`)).json()).checks.map(
        (row) => [row.key, row],
      ),
    );
  const mine = mockDb.promotionDecisions.filter((row) => row.runId === id);
  const learners = new Set(mine.map((row) => row.learnerId));
  const seen = await checks();
  expect(seen["placement"]!.count).toBe(mine.filter((row) => row.action === "skip").length);
  for (const row of mockDb.feeInvoices) {
    if (learners.has(row.learnerId)) row.status = "void";
  }
  expect((await checks())["arrears"]).toMatchObject({ state: "ok", count: 0, amounts: [] });
  for (const row of mockDb.entitlements) {
    if (row.tenantId === TENANT.littleSteps && row.moduleId === "M30") row.enabled = false;
  }
  expect((await checks())["courses"]!.state).toBe("module_off");

  await call("PUT", `/${id}/decisions/${mine[0]!.id}`, {
    action: "graduate",
    toClassGroupId: null,
    reasonKey: null,
  });
  const printed = await call("POST", `/${id}/prints`, { kind: "promotion", classGroupId: null });
  const { rows } = RunListSchema.parse(await printed.json());
  expect(rows.some((row) => row.action === "graduate" && row.name !== "")).toBe(true);
  const audit = mockDb.auditEvents.filter((row) => row.action === "m86.rolloverRun.listPrinted");
  expect(JSON.stringify(audit)).not.toContain(rows[0]!.name);
  await call("POST", `/${id}/discard`);
  expect((await call("GET", `/${id}/rehearsal`)).status).toBe(409);
});
