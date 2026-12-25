import type { ConcessionInput, FeeHeadInput, FeePlan, FeePlanInput } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { INSTITUTION, TENANT, USER, YEAR_LEVEL } from "../fixtures";
import { server } from "../node";

const head: FeeHeadInput = {
  institutionId: INSTITUTION.riversideSchool,
  code: "LAB",
  name: "Lab fee",
  taxRateBasisPoints: 2000,
  refundable: false,
  active: true,
};
const REASON = "Family hardship words";
const seeded = () => mockDb.feePlans.find((row) => row.tenantId === TENANT.riverside)!;
const planInput = (plan: FeePlan, change: Partial<FeePlanInput> = {}): FeePlanInput => ({
  institutionId: plan.institutionId,
  academicYearId: plan.academicYearId,
  programId: plan.programId,
  yearLevelId: plan.yearLevelId,
  name: plan.name,
  currency: plan.currency,
  lines: plan.lines,
  instalments: plan.instalments,
  ...change,
});
const learner = () => mockDb.learners.find((row) => row.tenantId === TENANT.riverside)!;
const concession = (feePlanId: string, change: object = {}): ConcessionInput => ({
  learnerId: learner().id,
  feePlanId,
  kind: "merit",
  mode: "fixed",
  value: 280_000,
  reason: REASON,
  validFrom: "2026-04-01",
  validTo: null,
  ...change,
});

async function send(method: string, path: string, body: unknown, user: string = USER.rvHelen) {
  const answer = await fetch(`http://localhost/api/v1${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      [MOCK_HEADER.tenant]: TENANT.riverside,
      [MOCK_HEADER.user]: user,
    },
    body: JSON.stringify(body),
  });
  const data = await answer.json();
  return { status: answer.status, data, path: data.error?.details?.[0]?.path };
}

describe("M18 fee setup", () => {
  beforeAll(() => server.listen());
  afterEach(() => resetMockDb());
  afterAll(() => server.close());

  it("adds and changes heads and plans", async () => {
    const lab = await send("POST", "/fee-heads", head);
    expect(lab.status).toBe(201);
    const own = `/fee-heads/${lab.data.id}`;
    expect((await send("PUT", own, { ...head, code: "tuition" })).path).toBe("code");
    expect((await send("PUT", own, { ...head, name: "Science lab" })).data.name).toBe(
      "Science lab",
    );

    const lines = [{ feeHeadId: lab.data.id, amount: 5000 }];
    const made = await send("POST", "/fee-plans", planInput(seeded(), { name: "Lab", lines }));
    expect([made.status, made.data.lines]).toEqual([201, lines]);
    // A head that is switched off stays in its plan but does not enter another one.
    await send("PUT", own, { ...head, active: false });
    const again = planInput(seeded(), { name: "Lab 2", lines });
    expect((await send("PUT", `/fee-plans/${made.data.id}`, again)).status).toBe(200);
    expect((await send("POST", "/fee-plans", again)).path).toBe("lines.0.feeHeadId");
  });

  it("refuses the same plans as the API", async () => {
    const plan = planInput(seeded());
    const [first, second] = plan.instalments as [
      FeePlan["instalments"][number],
      FeePlan["instalments"][number],
    ];
    for (const [change, path] of [
      [{ instalments: [first] }, "instalments"],
      [{ instalments: [first, { ...second, dueOn: first.dueOn }] }, "instalments"],
      [{ instalments: [first, { ...second, code: first.code.toLowerCase() }] }, "instalments"],
      [{ lines: [...plan.lines, ...plan.lines] }, "lines"],
      [{ academicYearId: "nope" }, "academicYearId"],
      [{ programId: "nope" }, "programId"],
      [{ programId: null, yearLevelId: YEAR_LEVEL.rvYearFive }, "yearLevelId"],
      [{ yearLevelId: YEAR_LEVEL.lsSeedlings }, "yearLevelId"],
      [{ institutionId: INSTITUTION.littleSteps }, "institutionId"],
    ] as const) {
      const answer = await send("PUT", `/fee-plans/${seeded().id}`, { ...plan, ...change });
      expect([answer.status, answer.path]).toEqual([400, path]);
    }
    expect((await send("PUT", "/fee-plans/nope", plan)).status).toBe(404);
  });

  it("gives and ends a concession, with the reason out of the audit", async () => {
    const plan = seeded();
    const given = await send("POST", "/concessions", concession(plan.id));
    expect([given.status, given.data.validTo]).toEqual([201, null]);
    for (const [change, status, path] of [
      [{}, 409, "validFrom"],
      [{ kind: "other", value: 280_001 }, 400, "value"],
      [{ kind: "other", mode: "percent", value: 10_001 }, 400, "value"],
      [{ kind: "award_credit" }, 400, "kind"],
      [{ kind: "other", learnerId: "nope" }, 400, "learnerId"],
      [{ kind: "other", feePlanId: "nope" }, 400, "feePlanId"],
      [{ kind: "other", validTo: "2026-03-01" }, 400, "validTo"],
    ] as const) {
      const answer = await send("POST", "/concessions", concession(plan.id, change));
      expect([answer.status, answer.path]).toEqual([status, path]);
    }
    const own = `/fee-plans/${plan.id}`;
    expect((await send("PUT", own, planInput(plan, { currency: "USD" }))).path).toBe("currency");
    const small = plan.lines.map((line) => ({ ...line, amount: 1 }));
    expect((await send("PUT", own, planInput(plan, { lines: small }))).path).toBe("lines");

    const end = `/concessions/${given.data.id}/end`;
    expect((await send("POST", end, { validTo: "2026-03-31" })).status).toBe(400);
    expect((await send("POST", end, { validTo: "2026-05-31" })).data.validTo).toBe("2026-05-31");
    expect((await send("POST", end, { validTo: "2026-06-30" })).status).toBe(409);
    const next = concession(plan.id, { validFrom: "2026-06-01" });
    expect((await send("POST", "/concessions", next)).status).toBe(201);
    const actions = mockDb.auditEvents.filter((row) => row.targetId === given.data.id);
    expect(actions.map((row) => row.action)).toEqual([
      "m18.concession.created",
      "m18.concession.ended",
    ]);
    expect(JSON.stringify(actions)).not.toContain(REASON);
  });

  it("is closed to other places and to people without the right", async () => {
    const other = { ...head, institutionId: INSTITUTION.littleSteps };
    expect((await send("POST", "/fee-heads", other)).path).toBe("institutionId");
    const foreign = mockDb.concessions.find((row) => row.tenantId === TENANT.littleSteps)!;
    const end = await send("POST", `/concessions/${foreign.id}/end`, { validTo: "2026-09-30" });
    expect(end.status).toBe(404);
    expect((await send("POST", "/fee-heads", head, USER.rvTom)).status).toBe(403);
  });
});
