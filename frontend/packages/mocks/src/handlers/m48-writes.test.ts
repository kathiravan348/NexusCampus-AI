import {
  FileLinkSchema,
  PayRunSchema,
  PayrollAnomalyFlagSchema,
  PayslipSchema,
  pageSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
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

const rv = TENANT.riverside;
const ls = TENANT.littleSteps;
const nb = TENANT.northbridge;
const PayslipPageSchema = pageSchema(PayslipSchema);

const staffId = (personId: string) =>
  ROLE_PROFILES.find((p) => p.personId === personId && p.kind === "staff")!.id;
const rvHelenProfile = staffId(PERSON.rvHelen);

const rvPaidRun = STAGE5_PAY_IDS[rv].paidRun;
const rvPreviewRun = STAGE5_PAY_IDS[rv].otherRun;
const rvTomSlip = STAFF_PAY_IDS[STAFF_EMPLOYMENT.rvTom].slip;
const rvHelenSlip = STAFF_PAY_IDS[STAFF_EMPLOYMENT.rvHelen].slip;
const nbPaidRun = STAGE5_PAY_IDS[nb].paidRun;
const nbAnomaly = STAGE5_PAY_IDS[nb].anomaly;
const nbRobertSlip = STAFF_PAY_IDS[STAFF_EMPLOYMENT.nbRobert].slip;

function post(
  path: string,
  body?: unknown,
  options: { user?: string; tenant?: string; key?: string | null } = {},
) {
  const { user = USER.rvHelen, tenant = rv, key = globalThis.crypto.randomUUID() } = options;
  const headers: Record<string, string> = {
    [MOCK_HEADER.tenant]: tenant,
    [MOCK_HEADER.user]: user,
    ...(body === undefined ? {} : { "Content-Type": "application/json" }),
  };
  if (key !== null) headers["Idempotency-Key"] = key;
  return fetch(`http://localhost/api/v1${path}`, {
    method: "POST",
    headers,
    body: body === undefined ? null : JSON.stringify(body),
  });
}

function getFile(path: string, options: { user?: string; tenant?: string } = {}) {
  const { user = USER.rvTom, tenant = rv } = options;
  return fetch(`http://localhost/api/v1${path}`, {
    headers: { [MOCK_HEADER.tenant]: tenant, [MOCK_HEADER.user]: user },
  });
}

function seedDraftRun() {
  const baseRun = mockDb.payRuns.find((r) => r.id === rvPreviewRun)!;
  const baseFlag = mockDb.payrollAnomalyFlags.find((f) => f.tenantId === rv)!;
  const tomBase = mockDb.payslips.find((s) => s.id === rvTomSlip)!;
  const helenBase = mockDb.payslips.find((s) => s.id === rvHelenSlip)!;
  const runId = "pay-run-rv-draft-test";
  const flagId = "pay-anomaly-rv-crit-test";
  const draftRun = PayRunSchema.parse({
    ...baseRun,
    id: runId,
    status: "draft",
    staffCount: 0,
    grossTotal: 0,
    deductionTotal: 0,
    netTotal: 0,
  });
  const slip1 = PayslipSchema.parse({
    ...tomBase,
    id: "payslip-rv-draft-tom",
    payRunId: runId,
    publishedAt: null,
  });
  const slip2 = PayslipSchema.parse({
    ...helenBase,
    id: "payslip-rv-draft-helen",
    payRunId: runId,
    publishedAt: null,
  });
  const criticalFlag = PayrollAnomalyFlagSchema.parse({
    ...baseFlag,
    id: flagId,
    payRunId: runId,
    payslipId: slip1.id,
    severity: "critical",
    resolution: "open",
    resolvedByStaffProfileId: null,
    resolvedAt: null,
    resolutionNote: null,
  });
  mockDb.payRuns.push(draftRun);
  mockDb.payslips.push(slip1, slip2);
  mockDb.payrollAnomalyFlags.push(criticalFlag);
  return { runId, flagId, slip1, slip2 };
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  vi.useRealTimers();
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M48 writes — pay run lifecycle and anomaly flag decisions", () => {
  it("runs draft -> calculated -> flag decision -> approved -> published -> paid", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-08T09:00:00Z"));
    const { runId, flagId, slip1, slip2 } = seedDraftRun();

    const calcKey = globalThis.crypto.randomUUID();
    const calcRes = await post(`/pay-runs/${runId}/calculate`, undefined, { key: calcKey });
    expect(calcRes.status).toBe(200);
    const calculated = PayRunSchema.parse(await calcRes.json());
    expect(calculated).toMatchObject({
      status: "calculated",
      staffCount: 2,
      grossTotal: slip1.gross + slip2.gross,
      deductionTotal: slip1.deductions + slip2.deductions,
      netTotal: slip1.net + slip2.net,
      updatedAt: "2026-12-08T09:00:00.000Z",
    });

    vi.setSystemTime(new Date("2026-12-08T09:05:00Z"));
    const calcReplay = await post(`/pay-runs/${runId}/calculate`, undefined, { key: calcKey });
    expect(calcReplay.status).toBe(200);
    expect(await calcReplay.json()).toEqual(calculated);
    expect(mockDb.payRuns.find((r) => r.id === runId)?.updatedAt).toBe(calculated.updatedAt);

    expect((await post(`/pay-runs/${runId}/publish-payslips`)).status).toBe(409);
    expect((await post(`/pay-runs/${runId}/pay`)).status).toBe(409);
    expect((await post(`/pay-runs/${runId}/approve`)).status).toBe(409);

    const flagPath = `/payroll-anomaly-flags/${flagId}/decision`;
    const confirm = { resolution: "confirmed_issue", note: null };
    const noNote = await post(flagPath, { resolution: "dismissed", note: null });
    expect(noNote.status).toBe(422);
    expect(await noNote.json()).toMatchObject({ error: { details: [{ path: "note" }] } });

    const secret = "salary-88123-account-9941";
    const badExtra = await post(flagPath, { resolution: "dismissed", note: secret, extra: true });
    expect(badExtra.status).toBe(422);
    expect(await badExtra.text()).not.toContain(secret);

    const decideKey = globalThis.crypto.randomUUID();
    const decideRes = await post(
      flagPath,
      { resolution: "dismissed", note: "Verified bonus adjustment." },
      { key: decideKey },
    );
    expect(decideRes.status).toBe(200);
    const decided = PayrollAnomalyFlagSchema.parse(await decideRes.json());
    expect(decided).toMatchObject({
      resolution: "dismissed",
      resolvedByStaffProfileId: rvHelenProfile,
      resolvedAt: "2026-12-08T09:05:00.000Z",
      resolutionNote: "Verified bonus adjustment.",
    });
    expect(await (await post(flagPath, confirm, { key: decideKey })).json()).toEqual(decided);
    expect((await post(flagPath, confirm)).status).toBe(409);

    const approveKey = globalThis.crypto.randomUUID();
    const approveRes = await post(`/pay-runs/${runId}/approve`, undefined, { key: approveKey });
    expect(approveRes.status).toBe(200);
    const approved = PayRunSchema.parse(await approveRes.json());
    expect(approved).toMatchObject({
      status: "approved",
      approvedByStaffProfileId: rvHelenProfile,
      approvedAt: "2026-12-08T09:05:00.000Z",
    });
    const approveReplay = await post(`/pay-runs/${runId}/approve`, undefined, { key: approveKey });
    expect(await approveReplay.json()).toEqual(approved);
    expect((await post(`/pay-runs/${runId}/cancel`)).status).toBe(409);

    vi.setSystemTime(new Date("2026-12-08T09:10:00Z"));
    const publishKey = globalThis.crypto.randomUUID();
    const pubPath = `/pay-runs/${runId}/publish-payslips`;
    const publishRes = await post(pubPath, undefined, { key: publishKey });
    expect(publishRes.status).toBe(200);
    const page = PayslipPageSchema.parse(await publishRes.json());
    expect(page.total).toBe(2);
    expect(page.items.every((s) => s.publishedAt === "2026-12-08T09:10:00.000Z")).toBe(true);
    expect(await (await post(pubPath, undefined, { key: publishKey })).json()).toEqual(page);

    const payRes = await post(`/pay-runs/${runId}/pay`);
    expect(payRes.status).toBe(200);
    expect(PayRunSchema.parse(await payRes.json()).status).toBe("paid");
    expect((await post(`/pay-runs/${runId}/cancel`)).status).toBe(409);
  });

  it("cancels draft/calculated runs and rejects calculating a run with no payslips", async () => {
    const emptyCalc = await post(`/pay-runs/${STAGE5_PAY_IDS[ls].otherRun}/calculate`, undefined, {
      user: USER.lsPriya,
      tenant: ls,
    });
    expect(emptyCalc.status).toBe(409);

    const cancelled = await post(`/pay-runs/${rvPreviewRun}/cancel`);
    expect(cancelled.status).toBe(200);
    expect(PayRunSchema.parse(await cancelled.json()).status).toBe("cancelled");
    expect((await post(`/pay-runs/${rvPreviewRun}/cancel`)).status).toBe(409);
  });
});

describe("M48 — payslip file links, access, isolation and entitlement", () => {
  it("returns opaque link for own published payslip, 404 for unpublished/other/no file", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-08T10:00:00Z"));
    const { slip1 } = seedDraftRun();

    const own = await getFile(`/payslips/${rvTomSlip}/file`);
    expect(own.status).toBe(200);
    const link = FileLinkSchema.parse(await own.json());
    expect(link.expiresAt).toBe("2026-12-08T10:05:00.000Z");
    expect(link.url).toMatch(/^https:\/\/storage\.invalid\/files\/[0-9a-f-]+$/);
    expect(link.url).not.toMatch(/payslip|tom|rv|tenant/i);

    expect((await getFile(`/payslips/${slip1.id}/file`)).status).toBe(404);
    expect((await getFile(`/payslips/${rvHelenSlip}/file`)).status).toBe(404);
    expect((await getFile(`/payslips/${slip1.id}/file`, { user: USER.rvHelen })).status).toBe(200);

    const idx = mockDb.payslips.findIndex((s) => s.id === rvTomSlip);
    mockDb.payslips[idx] = { ...mockDb.payslips[idx]!, file: null };
    expect((await getFile(`/payslips/${rvTomSlip}/file`, { user: USER.rvHelen })).status).toBe(404);
  });

  it("enforces permissions, active profile, tenant isolation, key and M48 entitlement", async () => {
    const { runId, flagId } = seedDraftRun();
    const writes = [
      [`/pay-runs/${runId}/calculate`, undefined],
      [`/pay-runs/${rvPreviewRun}/approve`, undefined],
      [`/pay-runs/${rvPaidRun}/pay`, undefined],
      [`/pay-runs/${runId}/cancel`, undefined],
      [`/pay-runs/${rvPaidRun}/publish-payslips`, undefined],
      [`/payroll-anomaly-flags/${flagId}/decision`, { resolution: "confirmed_issue", note: null }],
    ] as const;

    for (const [path, body] of writes) {
      expect((await post(path, body, { key: null })).status).toBe(400);
      for (const denied of [USER.rvTom, USER.rvGrace, USER.rvOliver]) {
        const res = await post(path, body, { user: denied });
        expect(res.status).toBe(403);
        expect(await res.json()).toMatchObject({ error: { code: "forbidden" } });
      }
    }
    for (const denied of [USER.rvGrace, USER.rvOliver]) {
      const res = await getFile(`/payslips/${rvTomSlip}/file`, { user: denied });
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "forbidden" } });
    }

    for (const res of [
      await post(`/pay-runs/${nbPaidRun}/calculate`),
      await post(`/payroll-anomaly-flags/${nbAnomaly}/decision`, {
        resolution: "confirmed_issue",
        note: null,
      }),
      await getFile(`/payslips/${nbRobertSlip}/file`, { user: USER.rvHelen }),
    ]) {
      expect(res.status).toBe(404);
      expect(await res.text()).not.toMatch(/Robert|Elena|490000|588000|deductions/i);
    }

    const helenIdx = mockDb.roleProfiles.findIndex((r) => r.id === rvHelenProfile);
    mockDb.roleProfiles[helenIdx] = { ...mockDb.roleProfiles[helenIdx]!, status: "inactive" };
    expect((await post(`/pay-runs/${runId}/calculate`)).status).toBe(403);

    mockDb.entitlements = mockDb.entitlements.filter(
      (row) => !(row.tenantId === rv && row.moduleId === "M48"),
    );
    for (const [path, body] of writes) {
      const res = await post(path, body);
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "module_disabled" } });
    }
    const disabledFile = await getFile(`/payslips/${rvTomSlip}/file`);
    expect(disabledFile.status).toBe(403);
    expect(await disabledFile.json()).toMatchObject({ error: { code: "module_disabled" } });
  });
});
