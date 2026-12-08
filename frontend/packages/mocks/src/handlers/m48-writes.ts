import {
  AnomalyFlagDecisionInputSchema,
  FileLinkSchema,
  PayRunSchema,
  PayrollAnomalyFlagSchema,
  PayslipSchema,
  pageSchema,
  type PayRun,
  type Payslip,
} from "@nexus/contracts";
import { HttpResponse, http, type JsonBodyType } from "msw";
import {
  ApiFailure,
  apiError,
  entitled,
  failureResponse,
  ofTenant,
  paginate,
  readViewer,
  tenantDate,
  type Viewer,
} from "../context";
import { mockDb } from "../db";
import { applyScenario, readScenario } from "../scenarios";
import { API_BASE, found, get, ok } from "./route";

/** M48 writes and payslip file links (NEX-421, D126, D140, D165): online only (L0). */

const STORAGE_ORIGIN = "https://storage.invalid";
const FETCH_TTL_MS = 5 * 60 * 1000;
const INVALID_FIELD = "Invalid payroll field";
const PAYSLIP_FILE = {
  module: "M48",
  permission: ["m48.payroll.read", "m48.payslip.read"],
} as const;
const PayslipPageSchema = pageSchema(PayslipSchema);

type ReplayEntry = { readonly status: number; readonly body: JsonBodyType };
interface WriteContext {
  readonly viewer: Viewer;
  readonly staffProfileId: string;
  readonly now: Date;
  readonly url: URL;
  readonly raw: unknown;
  readonly key: () => string;
}

/** Idempotency replay map keyed per mockDb table so `resetMockDb()` clears replays too. */
const replayCache = new WeakMap<object, Map<string, ReplayEntry>>();

function replays(): Map<string, ReplayEntry> {
  const table = mockDb.payRuns;
  let map = replayCache.get(table);
  if (!map) replayCache.set(table, (map = new Map()));
  return map;
}

function replayHit(key: string): Response | null {
  const cached = replays().get(key);
  return cached === undefined ? null : HttpResponse.json(cached.body, { status: cached.status });
}

function invalidBody(error: { issues: readonly { path: readonly PropertyKey[] }[] }): Response {
  return apiError(
    422,
    "invalid_request",
    error.issues.map((issue) => ({ path: issue.path.join(".") || "body", message: INVALID_FIELD })),
  );
}

function ownStaffProfileId(viewer: Viewer): string | null {
  return (
    ofTenant(mockDb.roleProfiles, viewer.tenantId).find(
      (profile) => profile.kind === "staff" && profile.personId === viewer.personId,
    )?.id ?? null
  );
}

function ownActiveStaffProfileId(viewer: Viewer, now: Date): string | null {
  const today = tenantDate(viewer.tenantId, now);
  return (
    ofTenant(mockDb.roleProfiles, viewer.tenantId).find(
      (p) =>
        p.kind === "staff" &&
        p.personId === viewer.personId &&
        p.status === "active" &&
        p.effectiveFrom <= today &&
        (p.effectiveTo === null || p.effectiveTo >= today),
    )?.id ?? null
  );
}

function payslipOwnerStaffProfileId(slip: Payslip, tenantId: string): string | null {
  return (
    ofTenant(mockDb.staffEmployments, tenantId).find(
      (employment) => employment.id === slip.staffEmploymentId,
    )?.staffProfileId ?? null
  );
}

function findPayRun(tenantId: string, runId: unknown): PayRun {
  return found(ofTenant(mockDb.payRuns, tenantId).find((item) => item.id === runId));
}

function savePayRun(row: PayRun, next: PayRun, key: string): Response {
  mockDb.payRuns[mockDb.payRuns.indexOf(row)] = next;
  replays().set(key, { status: 200, body: next });
  return HttpResponse.json(next);
}

async function writeM48(
  request: Request,
  action: (ctx: WriteContext) => Response,
): Promise<Response> {
  const early = await applyScenario(readScenario(request));
  if (early) return early;

  try {
    const viewer = readViewer(request);
    if (!entitled(viewer.tenantId, "M48")) throw new ApiFailure("module_disabled");
    if (!viewer.permissions.has("m48.payroll.run")) throw new ApiFailure("forbidden");
    const now = new Date();
    const staffProfileId = ownActiveStaffProfileId(viewer, now);
    if (staffProfileId === null) throw new ApiFailure("forbidden");
    const url = new URL(request.url);
    const key = () => {
      const value = request.headers.get("Idempotency-Key")?.trim();
      if (!value) {
        throw new ApiFailure("invalid_request", [
          { path: "Idempotency-Key", message: "Idempotency-Key is required" },
        ]);
      }
      return JSON.stringify([viewer.tenantId, viewer.userId, url.pathname, value]);
    };
    const raw: unknown = await request.json().catch(() => undefined);
    return action({ viewer, staffProfileId, now, url, raw, key });
  } catch (error) {
    if (error instanceof ApiFailure) return failureResponse(error);
    throw error;
  }
}

function calculatePayRun(ctx: WriteContext, runId: unknown): Response {
  const { tenantId } = ctx.viewer;
  const run = findPayRun(tenantId, runId);
  const key = ctx.key();
  const cached = replayHit(key);
  if (cached) return cached;
  if (run.status !== "draft" && run.status !== "calculated") throw new ApiFailure("conflict");

  const slips = ofTenant(mockDb.payslips, tenantId).filter((s) => s.payRunId === run.id);
  if (slips.length === 0) throw new ApiFailure("conflict");

  const grossTotal = slips.reduce((sum, s) => sum + s.gross, 0);
  const deductionTotal = slips.reduce((sum, s) => sum + s.deductions, 0);
  const netTotal = slips.reduce((sum, s) => sum + s.net, 0);
  const next = PayRunSchema.parse({
    ...run,
    status: "calculated",
    staffCount: slips.length,
    grossTotal,
    deductionTotal,
    netTotal,
    updatedAt: ctx.now.toISOString(),
  });
  return savePayRun(run, next, key);
}

function approvePayRun(ctx: WriteContext, runId: unknown): Response {
  const { tenantId } = ctx.viewer;
  const run = findPayRun(tenantId, runId);
  const key = ctx.key();
  const cached = replayHit(key);
  if (cached) return cached;
  if (run.status !== "calculated") throw new ApiFailure("conflict");

  const hasOpenCritical = ofTenant(mockDb.payrollAnomalyFlags, tenantId).some(
    (f) => f.payRunId === run.id && f.resolution === "open" && f.severity === "critical",
  );
  if (hasOpenCritical) throw new ApiFailure("conflict");

  const at = ctx.now.toISOString();
  const next = PayRunSchema.parse({
    ...run,
    status: "approved",
    approvedByStaffProfileId: ctx.staffProfileId,
    approvedAt: at,
    updatedAt: at,
  });
  return savePayRun(run, next, key);
}

function transitionPayRun(
  ctx: WriteContext,
  runId: unknown,
  allowed: readonly PayRun["status"][],
  status: PayRun["status"],
): Response {
  const run = findPayRun(ctx.viewer.tenantId, runId);
  const key = ctx.key();
  const cached = replayHit(key);
  if (cached) return cached;
  if (!allowed.includes(run.status)) throw new ApiFailure("conflict");

  const next = PayRunSchema.parse({ ...run, status, updatedAt: ctx.now.toISOString() });
  return savePayRun(run, next, key);
}

function publishPayslips(ctx: WriteContext, runId: unknown): Response {
  const { tenantId } = ctx.viewer;
  const run = findPayRun(tenantId, runId);
  const key = ctx.key();
  const cached = replayHit(key);
  if (cached) return cached;
  if (run.status !== "approved" && run.status !== "paid") throw new ApiFailure("conflict");

  const at = ctx.now.toISOString();
  const updates: { index: number; next: Payslip }[] = [];
  const slips: Payslip[] = [];
  for (let i = 0; i < mockDb.payslips.length; i += 1) {
    const slip = mockDb.payslips[i]!;
    if (slip.tenantId !== tenantId || slip.payRunId !== run.id) continue;
    const next =
      slip.publishedAt === null ? PayslipSchema.parse({ ...slip, publishedAt: at }) : slip;
    if (next !== slip) updates.push({ index: i, next });
    slips.push(next);
  }
  const page = PayslipPageSchema.parse(paginate(slips, ctx.url));
  for (const { index, next } of updates) mockDb.payslips[index] = next;
  replays().set(key, { status: 200, body: page });
  return HttpResponse.json(page);
}

function decideAnomalyFlag(ctx: WriteContext, flagId: unknown): Response {
  const { tenantId } = ctx.viewer;
  const flag = found(
    ofTenant(mockDb.payrollAnomalyFlags, tenantId).find((item) => item.id === flagId),
  );
  const key = ctx.key();
  const cached = replayHit(key);
  if (cached) return cached;

  const parsed = AnomalyFlagDecisionInputSchema.safeParse(ctx.raw);
  if (!parsed.success) return invalidBody(parsed.error);
  if (flag.resolution !== "open") throw new ApiFailure("conflict");

  const at = ctx.now.toISOString();
  const next = PayrollAnomalyFlagSchema.parse({
    ...flag,
    resolution: parsed.data.resolution,
    resolvedByStaffProfileId: ctx.staffProfileId,
    resolvedAt: at,
    resolutionNote: parsed.data.note,
  });
  mockDb.payrollAnomalyFlags[mockDb.payrollAnomalyFlags.indexOf(flag)] = next;
  replays().set(key, { status: 200, body: next });
  return HttpResponse.json(next);
}

export const m48WriteHandlers = [
  http.post(`*${API_BASE}/pay-runs/:id/calculate`, ({ request, params }) =>
    writeM48(request, (ctx) => calculatePayRun(ctx, params["id"])),
  ),
  http.post(`*${API_BASE}/pay-runs/:id/approve`, ({ request, params }) =>
    writeM48(request, (ctx) => approvePayRun(ctx, params["id"])),
  ),
  http.post(`*${API_BASE}/pay-runs/:id/pay`, ({ request, params }) =>
    writeM48(request, (ctx) => transitionPayRun(ctx, params["id"], ["approved"], "paid")),
  ),
  http.post(`*${API_BASE}/pay-runs/:id/cancel`, ({ request, params }) =>
    writeM48(request, (ctx) =>
      transitionPayRun(ctx, params["id"], ["draft", "calculated"], "cancelled"),
    ),
  ),
  http.post(`*${API_BASE}/pay-runs/:id/publish-payslips`, ({ request, params }) =>
    writeM48(request, (ctx) => publishPayslips(ctx, params["id"])),
  ),
  http.post(`*${API_BASE}/payroll-anomaly-flags/:id/decision`, ({ request, params }) =>
    writeM48(request, (ctx) => decideAnomalyFlag(ctx, params["id"])),
  ),
  get("/payslips/:id/file", PAYSLIP_FILE, (ctx) => {
    const { tenantId } = ctx.viewer;
    const row = found(
      ofTenant(mockDb.payslips, tenantId).find((item) => item.id === ctx.params["id"]),
    );
    if (!ctx.viewer.permissions.has("m48.payroll.read")) {
      const ownId = ownStaffProfileId(ctx.viewer);
      const ownerId = payslipOwnerStaffProfileId(row, tenantId);
      if (ownId === null || ownerId !== ownId || row.publishedAt === null) {
        throw new ApiFailure("not_found");
      }
    }
    if (row.file === null) throw new ApiFailure("not_found");
    const fetchToken = globalThis.crypto.randomUUID();
    const expiresAt = new Date(Date.now() + FETCH_TTL_MS).toISOString();
    return ok(FileLinkSchema, { url: `${STORAGE_ORIGIN}/files/${fetchToken}`, expiresAt });
  }),
];
