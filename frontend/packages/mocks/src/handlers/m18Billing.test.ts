import { FeeInvoiceRunSchema, type FeePlan } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, USER } from "../fixtures";
import { server } from "../node";
import { part } from "./m18Billing";

async function send(method: string, path: string, body: unknown, user: string = USER.rvHelen) {
  const answer = await fetch(`http://localhost/api/v1${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      [MOCK_HEADER.tenant]: TENANT.riverside,
      [MOCK_HEADER.user]: user,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await answer.json();
  return { status: answer.status, data, path: data.error?.details?.[0]?.path };
}
const plan = () => mockDb.feePlans.find((row) => row.tenantId === TENANT.riverside)!;
/** A learner of the plan, without a concession unless asked. */
const learnerId = (withConcession = false) => {
  const given = mockDb.concessions.find((row) => row.feePlanId === plan().id)!.learnerId;
  if (withConcession) return given;
  return mockDb.enrolments.find(
    (row) =>
      row.programId === plan().programId &&
      row.academicYearId === plan().academicYearId &&
      row.status === "active" &&
      row.learnerId !== given,
  )!.learnerId;
};
const ask = (change: object = {}) => ({
  feePlanId: plan().id,
  instalmentCode: "INST1",
  classGroupId: null,
  learnerId: learnerId(),
  ...change,
});

describe("M18 invoices of an instalment", () => {
  beforeAll(() => server.listen());
  afterEach(() => resetMockDb());
  afterAll(() => server.close());

  it("cuts amounts without a rest, also large ones", () => {
    expect(part(1000, 0, 3333) + part(1000, 3333, 6666) + part(1000, 6666, 10_000)).toBe(1000);
    expect(part(9_007_199_254_740_991, 0, 10_000)).toBe(9_007_199_254_740_991);
  });

  it("previews, posts the same amounts once, and voids", async () => {
    const seen = await send("POST", "/fee-invoices/preview", ask());
    const run = FeeInvoiceRunSchema.parse(seen.data);
    expect(run.rows.map((row) => [row.total, row.billed])).toEqual([[140_000, false]]);
    const body = { ...ask(), count: 1, total: 140_000 };
    expect((await send("POST", "/fee-invoices", { ...body, total: 1 })).path).toBe("total");
    expect((await send("POST", "/fee-invoices", { ...body, count: 2 })).path).toBe("count");
    const made = await send("POST", "/fee-invoices", body);
    expect([made.status, made.data.invoices[0].invoiceNumber]).toEqual([201, "INV-000001"]);
    expect((await send("POST", "/fee-invoices", body)).path).toBe("count");

    const { id: _id, tenantId: _t, createdAt: _c, updatedAt: _u, ...fields }: FeePlan = plan();
    void [_id, _t, _c, _u];
    const instalments = fields.instalments.map((row) => ({ ...row, code: `N${row.code}` }));
    const renamed = await send("PUT", `/fee-plans/${plan().id}`, { ...fields, instalments });
    expect([renamed.status, renamed.path]).toEqual([409, "instalments"]);

    const own = `/fee-invoices/${made.data.invoices[0].id}/void`;
    expect((await send("POST", own, {})).data.status).toBe("void");
    expect((await send("POST", own, {})).status).toBe(409);
    expect((await send("POST", "/fee-invoices/nope/void", {})).status).toBe(404);
    const again = await send("POST", "/fee-invoices", body);
    expect(again.data.invoices[0].invoiceNumber).toBe("INV-000002");
  });

  it("takes off percentages first and then fixed amounts", async () => {
    const given = learnerId(true);
    const old = mockDb.concessions.find((row) => row.learnerId === given)!;
    mockDb.concessions = [
      ...mockDb.concessions,
      { ...old, id: "con-fixed", kind: "other", mode: "fixed", value: 10_000 },
    ];
    const seen = await send("POST", "/fee-invoices/preview", ask({ learnerId: given }));
    expect(seen.data.rows[0].total).toBe(140_000 - 14_000 - 5_000);
  });

  it("refuses the same requests as the API", async () => {
    for (const [change, path] of [
      [{ learnerId: null }, "classGroupId"],
      [{ classGroupId: "x" }, "classGroupId"],
      [{ learnerId: null, classGroupId: "nope" }, "classGroupId"],
      [{ learnerId: "nope" }, "learnerId"],
      [{ feePlanId: "nope" }, "feePlanId"],
      [{ instalmentCode: "X9" }, "instalmentCode"],
    ] as const) {
      const answer = await send("POST", "/fee-invoices/preview", ask(change));
      expect([answer.status, answer.path]).toEqual([400, path]);
    }
    expect((await send("POST", "/fee-invoices/preview", ask(), USER.rvTom)).status).toBe(403);
  });
});
