import { ImportComparisonSchema, importFields } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, USER } from "../fixtures";
import { server } from "../node";

const TEN = TENANT.littleSteps;
const targets = importFields.fee_balance;
async function send(method: string, path: string, body?: unknown, user: string = USER.lsPriya) {
  const answer = await fetch(`http://localhost/api/v1${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      [MOCK_HEADER.tenant]: TEN,
      [MOCK_HEADER.user]: user,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: answer.status, data: await answer.json() };
}
const learner = () => mockDb.learners.find((row) => row.tenantId === TEN)!;
const head = () =>
  mockDb.feeHeads.find((row) => row.institutionId === learner().institutionId && row.active)!;
const year = () =>
  mockDb.calendars.find((row) => row.institutionId === learner().institutionId)!.id;
const compare = async (user?: string) =>
  send("GET", `/import-comparison?academicYearId=${year()}`, undefined, user);
const owed = (data: unknown) =>
  ImportComparisonSchema.parse(data)
    .classes.flatMap((row) => row.balances)
    .filter((row) => row.currency === "INR")
    .reduce((sum, row) => sum + row.amount, 0);

async function upload(rows: string[]) {
  const input = { entity: "fee_balance", fileName: "old.csv", sourceFormat: "csv" };
  const path = `/import-jobs/${(await send("POST", "/import-jobs", input)).data.id}`;
  const content = btoa([targets.join(","), ...rows].join("\n"));
  const seen = await send("POST", `${path}/preview`, { content, headers: targets, targets });
  expect(seen.status).toBe(200);
  return (accept?: number[]) =>
    send("POST", `${path}/apply`, { content, ...(accept ? { accept } : {}) });
}

describe("M09 opening balances and comparison", () => {
  beforeAll(() => server.listen());
  afterEach(() => resetMockDb());
  afterAll(() => server.close());

  it("saves open invoices once, with the same open balance as the rows", async () => {
    const before = owed((await compare()).data);
    const count = mockDb.feeInvoices.length;
    const row = (number: string, rest: string) => `${number},${learner().learnerNumber},${rest}`;
    const good = [
      row("OLD-1", `${head().code},150050,INR,2026-06-30`),
      row("OLD-2", `${head().code.toLowerCase()},2500,INR,2099-01-31`),
    ];
    const apply = await upload([
      ...good,
      row("old-1", `${head().code},1,INR,2026-06-30`),
      row("OLD-3", `${head().code},0,INR,2026-06-30`),
      row("OLD-4", `NOHEAD,5,INR,2026-06-30`),
      `OLD-5,NOBODY,${head().code},5,INR,2026-06-30`,
      row("OLD-6", `${head().code},5,ZZZ,2026-06-30`),
    ]);
    const checked = (await apply()).data;
    expect(checked.accepted).toEqual([2, 3]);
    expect(checked.issues.map((item: { code: string }) => item.code)).toEqual([
      "duplicate",
      "invalid",
      "reference",
      "reference",
      "reference",
    ]);
    expect(mockDb.feeInvoices).toHaveLength(count);
    expect((await apply([2, 3])).status).toBe(200);
    expect(mockDb.feeInvoices.at(-2)).toMatchObject({ issuedOn: "2026-06-30", total: 150050 });
    const audited = mockDb.auditEvents.filter((row) => row.action === "m18.feeInvoice.imported");
    expect(audited).toHaveLength(2);
    expect(JSON.stringify(audited)).not.toContain("OLD-1");
    expect(owed((await compare()).data)).toBe(before + 152550);
    expect((await (await upload(good))()).data.accepted).toEqual([]);
  });

  it("counts learners without names, and hides balances without the fee right", async () => {
    const { data } = await compare();
    const names = mockDb.people.map((row) => row.legalName);
    expect(names.filter((name) => JSON.stringify(data).includes(name))).toEqual([]);
    expect(data.classes.some((row: { learners: number }) => row.learners > 0)).toBe(true);
    expect((await compare(USER.lsArjun)).status).toBe(403);
    expect((await send("GET", "/import-comparison?academicYearId=unknown")).status).toBe(404);
    mockDb.roles = mockDb.roles.map((role) => ({
      ...role,
      permissions: role.permissions.filter((code) => code !== "m18.fees.read"),
    }));
    const hidden = (await compare()).data;
    expect([hidden.balancesShown, owed(hidden)]).toEqual([false, 0]);
  });
});
