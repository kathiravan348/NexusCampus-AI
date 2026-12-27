import {
  BankPaymentFileSchema,
  PayRunSchema,
  PayrollAnomalyFlagSchema,
  PayrollRulePackSchema,
  PayslipSchema,
  SalaryStructureSchema,
  StatutoryFilingSchema,
  pageSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import {
  PERSON,
  ROLE_PROFILES,
  STAFF_EMPLOYMENT,
  STAFF_PAY_IDS,
  STAGE5_PAY_IDS,
  TENANT,
  USER,
} from "../fixtures";
import { server } from "../node";
import type { Parser } from "./route";

const rv = TENANT.riverside;
const nb = TENANT.northbridge;

function staffProfileIdOf(personId: string): string {
  const row = ROLE_PROFILES.find((p) => p.personId === personId && p.kind === "staff");
  if (!row) throw new Error(`Missing staff profile for ${personId}`);
  return row.id;
}

const rvHelenProfile = staffProfileIdOf(PERSON.rvHelen);
const rvTomProfile = staffProfileIdOf(PERSON.rvTom);
const rvAmiraProfile = staffProfileIdOf(PERSON.rvAmira);
const nbElenaProfile = staffProfileIdOf(PERSON.nbElena);

const rvPaidRun = STAGE5_PAY_IDS[rv].paidRun;
const rvOtherRun = STAGE5_PAY_IDS[rv].otherRun;
const nbPaidRun = STAGE5_PAY_IDS[nb].paidRun;

const rvHelenSlip = STAFF_PAY_IDS[STAFF_EMPLOYMENT.rvHelen].slip;
const rvTomSlip = STAFF_PAY_IDS[STAFF_EMPLOYMENT.rvTom].slip;
const rvAmiraSlip = STAFF_PAY_IDS[STAFF_EMPLOYMENT.rvAmira].slip;
const nbElenaSlip = STAFF_PAY_IDS[STAFF_EMPLOYMENT.nbElena].slip;

const NON_PAYSLIP_ROUTES = [
  "/payroll-rule-packs",
  "/salary-structures",
  "/pay-runs",
  `/pay-runs/${rvPaidRun}`,
  "/statutory-filings",
  "/bank-payment-files",
  "/payroll-anomaly-flags",
] as const;

const PAYSLIP_ROUTES = ["/payslips", `/payslips/${rvTomSlip}`] as const;
const ALL_ROUTES = [...NON_PAYSLIP_ROUTES, ...PAYSLIP_ROUTES] as const;

function get(path: string, userId: string = USER.rvHelen, tenantId: string = rv) {
  return fetch(`http://localhost/api/v1${path}`, {
    headers: { [MOCK_HEADER.tenant]: tenantId, [MOCK_HEADER.user]: userId },
  });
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

describe("M48 read handlers", () => {
  it("serves all M48 endpoints and filters to admin with contract-valid rows", async () => {
    const ofRv = <T extends { tenantId: string }>(rows: readonly T[]) =>
      rows.filter((r) => r.tenantId === rv);

    const cases: readonly [string, Parser<{ items: unknown[] }>, readonly unknown[]][] = [
      ["/payroll-rule-packs", pageSchema(PayrollRulePackSchema), mockDb.payrollRulePacks],
      [
        `/salary-structures?staffEmploymentId=${STAFF_EMPLOYMENT.rvTom}`,
        pageSchema(SalaryStructureSchema),
        ofRv(mockDb.salaryStructures).filter((r) => r.staffEmploymentId === STAFF_EMPLOYMENT.rvTom),
      ],
      ["/pay-runs", pageSchema(PayRunSchema), ofRv(mockDb.payRuns)],
      [
        `/payslips?payRunId=${rvPaidRun}&staffProfileId=${rvTomProfile}`,
        pageSchema(PayslipSchema),
        ofRv(mockDb.payslips).filter((r) => r.id === rvTomSlip),
      ],
      [`/payslips?payRunId=${rvOtherRun}`, pageSchema(PayslipSchema), []],
      ["/statutory-filings", pageSchema(StatutoryFilingSchema), ofRv(mockDb.statutoryFilings)],
      [
        `/bank-payment-files?payRunId=${rvPaidRun}`,
        pageSchema(BankPaymentFileSchema),
        ofRv(mockDb.bankPaymentFiles),
      ],
      [
        `/payroll-anomaly-flags?payRunId=${rvPaidRun}`,
        pageSchema(PayrollAnomalyFlagSchema),
        ofRv(mockDb.payrollAnomalyFlags),
      ],
    ];
    for (const [route, schema, expected] of cases) {
      const { items } = await parse(await get(route), schema);
      // Lists come newest first; the rows themselves stand in the order they were written.
      expect(items).toHaveLength(expected.length);
      expect(items).toEqual(expect.arrayContaining([...expected]));
    }

    const oneRun = await parse(await get(`/pay-runs/${rvPaidRun}`), PayRunSchema);
    expect(oneRun.id).toBe(rvPaidRun);

    const oneSlip = await parse(await get(`/payslips/${rvTomSlip}`), PayslipSchema);
    expect(oneSlip.id).toBe(rvTomSlip);
  });

  it("lists every M48 endpoint cleanly across all 5 demo tenants", async () => {
    const tenants: readonly [string, string, number, number][] = [
      [TENANT.littleSteps, USER.lsPriya, 1, 2],
      [TENANT.riverside, USER.rvHelen, 3, 2],
      [TENANT.northbridge, USER.nbRobert, 3, 2],
      [TENANT.apex, USER.axKarthik, 3, 2],
      [TENANT.harmony, USER.hmWeiLing, 3, 1],
    ];
    for (const [tenantId, userId, staffPayRows, runs] of tenants) {
      const checks: readonly [string, Parser<{ total: number }>, number][] = [
        ["/payroll-rule-packs", pageSchema(PayrollRulePackSchema), 4],
        ["/salary-structures", pageSchema(SalaryStructureSchema), staffPayRows],
        ["/pay-runs", pageSchema(PayRunSchema), runs],
        ["/payslips", pageSchema(PayslipSchema), staffPayRows],
        ["/statutory-filings", pageSchema(StatutoryFilingSchema), 1],
        ["/bank-payment-files", pageSchema(BankPaymentFileSchema), 1],
        ["/payroll-anomaly-flags", pageSchema(PayrollAnomalyFlagSchema), 1],
      ];
      for (const [route, schema, expected] of checks) {
        const page = await parse(await get(route, userId, tenantId), schema);
        expect(page.total).toBe(expected);
      }
    }
  });

  it("returns 404 without leaking data for cross-tenant ids and filters", async () => {
    const crossTenantRoutes = [
      `/salary-structures?staffEmploymentId=${STAFF_EMPLOYMENT.nbElena}`,
      `/pay-runs/${nbPaidRun}`,
      `/payslips?payRunId=${nbPaidRun}`,
      `/payslips?staffProfileId=${nbElenaProfile}`,
      `/payslips/${nbElenaSlip}`,
      `/bank-payment-files?payRunId=${nbPaidRun}`,
      `/payroll-anomaly-flags?payRunId=${nbPaidRun}`,
    ];
    for (const route of crossTenantRoutes) {
      const res = await get(route);
      expect(res.status).toBe(404);
      const body = await res.json();
      expect(body).toMatchObject({ error: { code: "not_found" } });
      const text = JSON.stringify(body);
      expect(text).not.toMatch(/Elena|490000|4302|BASIC/i);
    }
  });

  it("limits teachers to own published payslips and returns 404 for others", async () => {
    const tomList = await parse(await get("/payslips", USER.rvTom), pageSchema(PayslipSchema));
    expect(tomList.items).toHaveLength(1);
    expect(tomList.items[0]?.id).toBe(rvTomSlip);

    const tomFiltered = await parse(
      await get(`/payslips?payRunId=${rvPaidRun}&staffProfileId=${rvTomProfile}`, USER.rvTom),
      pageSchema(PayslipSchema),
    );
    expect(tomFiltered.items).toHaveLength(1);

    const tomDetail = await parse(await get(`/payslips/${rvTomSlip}`, USER.rvTom), PayslipSchema);
    expect(tomDetail.id).toBe(rvTomSlip);

    for (const route of [
      `/payslips?staffProfileId=${rvAmiraProfile}`,
      `/payslips?staffProfileId=${rvHelenProfile}`,
      `/payslips/${rvAmiraSlip}`,
      `/payslips/${rvHelenSlip}`,
    ]) {
      const res = await get(route, USER.rvTom);
      expect(res.status).toBe(404);
      const body = await res.json();
      expect(body).toMatchObject({ error: { code: "not_found" } });
      expect(JSON.stringify(body)).not.toMatch(/Amira|Helen|280000|4203|4201/i);
    }

    const tomSlipRow = mockDb.payslips.find((row) => row.id === rvTomSlip);
    if (!tomSlipRow) throw new Error("Missing Tom payslip");
    tomSlipRow.publishedAt = null;

    const draftList = await parse(await get("/payslips", USER.rvTom), pageSchema(PayslipSchema));
    expect(draftList.items).toHaveLength(0);

    const draftDetail = await get(`/payslips/${rvTomSlip}`, USER.rvTom);
    expect(draftDetail.status).toBe(404);
    expect(await draftDetail.json()).toMatchObject({ error: { code: "not_found" } });

    const adminDraft = await parse(
      await get(`/payslips/${rvTomSlip}`, USER.rvHelen),
      PayslipSchema,
    );
    expect(adminDraft.publishedAt).toBeNull();
  });

  it("denies teacher with 403 on all non-payslip M48 endpoints", async () => {
    for (const route of NON_PAYSLIP_ROUTES) {
      const res = await get(route, USER.rvTom);
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "forbidden" } });
    }
  });

  it("allows /statutory-filings with m48.filing.manage alone", async () => {
    for (const role of mockDb.roles.filter((r) => r.tenantId === rv)) {
      role.permissions = role.permissions.filter((p) => p !== "m48.payroll.read");
    }
    const filings = await parse(await get("/statutory-filings"), pageSchema(StatutoryFilingSchema));
    expect(filings.total).toBe(1);
    expect((await get("/pay-runs")).status).toBe(403);
  });

  it("denies guardian and learner with 403 on every M48 endpoint", async () => {
    for (const userId of [USER.rvGrace, USER.rvOliver]) {
      for (const route of ALL_ROUTES) {
        const res = await get(route, userId);
        expect(res.status).toBe(403);
        const body = await res.json();
        expect(body).toMatchObject({ error: { code: "forbidden" } });
        expect(JSON.stringify(body)).not.toMatch(/280000|4202/i);
      }
    }
  });

  it("returns 403 module_disabled when M48 is not entitled", async () => {
    mockDb.entitlements = mockDb.entitlements.filter(
      (row) => !(row.tenantId === rv && row.moduleId === "M48"),
    );
    for (const route of ALL_ROUTES) {
      const res = await get(route);
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "module_disabled" } });
    }
  });

  it("serves pay runs, payslips and filings with the latest first", async () => {
    const runs = await parse(await get("/pay-runs"), pageSchema(PayRunSchema));
    const dates = runs.items.map((row) => row.payDate);
    expect(dates).toEqual([...dates].sort().reverse());
    const slips = await parse(await get("/payslips"), pageSchema(PayslipSchema));
    const order = slips.items.map((row) => runs.items.findIndex((run) => run.id === row.payRunId));
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });
});
