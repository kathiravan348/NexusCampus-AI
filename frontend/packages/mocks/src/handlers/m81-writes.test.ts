import { EsgCarbonReportSchema } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { INSTITUTION, TENANT, USER } from "../fixtures";
import {
  ESG_FX_DRAFT,
  ESG_FX_FACTOR,
  ESG_FX_RECORD,
  ESG_FX_REPORT,
  esgFxFactorId,
} from "../fixtures/ids-stage7-esg";
import { server } from "../node";

const call = (method: string, path: string, body: unknown = {}) =>
  fetch(`http://localhost/api/v1/esg-${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      [MOCK_HEADER.tenant]: TENANT.riverside,
      [MOCK_HEADER.user]: USER.rvHelen,
      "Idempotency-Key": crypto.randomUUID(),
    },
    body: JSON.stringify(body),
  });
const post = async (path: string, body?: unknown) => (await call("POST", path, body)).status;
const remove = async (path: string) => (await call("DELETE", path)).status;
const november = { periodStart: "2026-11-01", periodEnd: "2026-11-30" };
const october = { periodStart: "2026-10-01", periodEnd: "2026-10-31" };
const usage = {
  institutionId: INSTITUTION.riversideSchool,
  activity: "electricity",
  quantity: 1000,
  participantCount: null,
  ...november,
};
const add = (values: object = {}) => post("resource-records", { ...usage, ...values });
const factor = {
  activity: "electricity",
  kgCo2ePerUnit: 0.4,
  sourceLabel: "New supplier contract",
  validFrom: "2026-11-01",
};
const addFactor = (values: object = {}) => post("emission-factors", { ...factor, ...values });
const make = (values: object = {}) =>
  call("POST", "carbon-reports", {
    institutionId: INSTITUTION.riversideSchool,
    ...november,
    ...values,
  });
const approve = (id: string) => post(`carbon-reports/${id}/approve`);
const withdraw = (id: string) => post(`carbon-reports/${id}/withdraw`);
const write = async (id: string, narrative: string | null = "Less electricity than before.") =>
  (await call("PATCH", `carbon-reports/${id}`, { narrative })).status;
const decide = (id: string, decision = "accepted") =>
  post(`report-drafts/${id}/decision`, { decision });
const report = (id: string) => mockDb.esgReports.find((row) => row.id === id)!;
const drop = (code: string) => {
  for (const role of mockDb.roles) {
    role.permissions = role.permissions.filter((held) => held !== code);
  }
};

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M81 entering usage", () => {
  it("takes one total per activity and period, and gives unit and category itself", async () => {
    expect(await add()).toBe(201);
    expect(mockDb.esgRecords.at(-1)).toMatchObject({
      unit: "kwh",
      category: "energy",
      source: "manual",
    });
    expect(await add({ periodStart: "2026-11-30", periodEnd: "2026-12-05" })).toBe(409);
    expect(await add({ activity: "gas", unit: "km" })).toBe(422);
    expect(await add({ activity: "gas", periodEnd: "2027-06-30" })).toBe(400);
    expect(await add({ institutionId: INSTITUTION.northbridge })).toBe(400);
  });

  it("needs at least five people for travel, and none for anything else", async () => {
    expect(await add({ activity: "bus" })).toBe(422);
    expect(await add({ activity: "bus", participantCount: 4 })).toBe(422);
    expect(await add({ participantCount: 9 })).toBe(422);
    expect(await add({ activity: "bus", participantCount: 5 })).toBe(201);
  });

  it("removes a typed entry, never a meter's", async () => {
    expect(await remove(`resource-records/${ESG_FX_RECORD.rvDiesel}`)).toBe(200);
    expect(await remove(`resource-records/${ESG_FX_RECORD.rvElectricity}`)).toBe(409);
  });
});

describe("M81 own factors", () => {
  it("take over from their first day, and give it back when removed", async () => {
    const before = () => mockDb.esgFactors.find((row) => row.id === ESG_FX_FACTOR.rvElectricity)!;
    expect(await addFactor()).toBe(201);
    expect(before().validTo).toBe("2026-10-31");
    expect(await addFactor()).toBe(409);
    expect(await addFactor({ validFrom: "2026-10-15" })).toBe(409);
    expect(await remove(`emission-factors/${ESG_FX_FACTOR.rvElectricity}`)).toBe(409);
    expect(await remove(`emission-factors/${mockDb.esgFactors.at(-1)!.id}`)).toBe(200);
    expect(before().validTo).toBeNull();
  });

  it("stay while a report uses them; the platform's are out of reach", async () => {
    expect(await remove(`emission-factors/${ESG_FX_FACTOR.rvElectricity}`)).toBe(409);
    expect(await remove(`emission-factors/${esgFxFactorId("gas")}`)).toBe(404);
  });
});

describe("M81 making a report", () => {
  it("calculates it from the entries inside the period, with the own factor first", async () => {
    expect((await make()).status).toBe(409);
    await add();
    await add({ activity: "gas", quantity: 10.05 });
    await add({ activity: "diesel", periodStart: "2026-11-15", periodEnd: "2026-12-10" });
    await addFactor();
    const made = EsgCarbonReportSchema.parse(await (await make()).json());
    expect(made.lines.map(({ activity, kgCo2e }) => [activity, kgCo2e])).toEqual([
      ["electricity", 400],
      ["gas", 2.01],
    ]);
    expect(made).toMatchObject({ totalKgCo2e: 402.01, status: "draft", narrative: null });
    expect((await make()).status).toBe(409);
    expect((await make({ totalKgCo2e: 1 })).status).toBe(422);
  });

  it("needs a factor for every activity", async () => {
    await add();
    mockDb.esgFactors = mockDb.esgFactors.filter((row) => row.activity !== "electricity");
    expect((await make()).status).toBe(409);
  });

  it("makes the same October report again after the draft is deleted", async () => {
    const old = report(ESG_FX_REPORT.rvOctober);
    expect(await remove(`carbon-reports/${old.id}`)).toBe(200);
    expect(mockDb.esgReportDrafts.some((row) => row.reportId === old.id)).toBe(false);
    const made = EsgCarbonReportSchema.parse(await (await make(october)).json());
    expect(made.lines).toEqual(old.lines);
    expect(made.totalKgCo2e).toBe(old.totalKgCo2e);
  });
});

describe("M81 approving", () => {
  it("fixes the numbers and the text; withdrawing is for good", async () => {
    const id = ESG_FX_REPORT.rvOctober;
    expect(await withdraw(id)).toBe(409);
    expect(await write(id)).toBe(200);
    expect(await approve(id)).toBe(200);
    expect(report(id).approvedByStaffProfileId).not.toBeNull();
    expect(await Promise.all([write(id), approve(id), remove(`carbon-reports/${id}`)])).toEqual([
      409, 409, 409,
    ]);
    expect(await decide(ESG_FX_DRAFT.rvOctober)).toBe(409);
    expect(await withdraw(id)).toBe(200);
    expect(await approve(id)).toBe(409);
  });

  it("is refused when the entries or factors changed since", async () => {
    await remove(`resource-records/${ESG_FX_RECORD.rvDiesel}`);
    expect(await approve(ESG_FX_REPORT.rvOctober)).toBe(409);
  });

  it("is never done by accepting an AI text", async () => {
    const id = ESG_FX_REPORT.rvOctober;
    expect(await decide(ESG_FX_DRAFT.rvOctober)).toBe(200);
    expect(report(id).status).toBe("draft");
    expect(report(id).narrative).toMatch(/^अक्टूबर/);
    expect(await decide(ESG_FX_DRAFT.rvOctober, "dismissed")).toBe(409);
  });
});

describe("M81 access", () => {
  it("hides another institution's rows", async () => {
    expect(
      await Promise.all([
        remove(`resource-records/${ESG_FX_RECORD.nbHazardous}`),
        write(ESG_FX_REPORT.nbOctober),
        remove(`carbon-reports/${ESG_FX_REPORT.nbOctober}`),
        approve(ESG_FX_REPORT.nbOctober),
        withdraw(ESG_FX_REPORT.nbOctober),
        decide(ESG_FX_DRAFT.nbOctober),
      ]),
    ).toEqual(Array(6).fill(404));
  });

  it("keeps preparing and approving apart", async () => {
    drop("m81.reports.approve");
    expect(await approve(ESG_FX_REPORT.rvOctober)).toBe(403);
    expect(await withdraw(ESG_FX_REPORT.rvSeptember)).toBe(403);
    resetMockDb();
    drop("m81.sustainability.manage");
    expect(
      await Promise.all([
        add(),
        addFactor(),
        make().then((answer) => answer.status),
        write(ESG_FX_REPORT.rvOctober),
        remove(`carbon-reports/${ESG_FX_REPORT.rvOctober}`),
        remove(`resource-records/${ESG_FX_RECORD.rvDiesel}`),
        remove(`emission-factors/${ESG_FX_FACTOR.rvElectricity}`),
        decide(ESG_FX_DRAFT.rvOctober),
      ]),
    ).toEqual(Array(8).fill(403));
  });
});
