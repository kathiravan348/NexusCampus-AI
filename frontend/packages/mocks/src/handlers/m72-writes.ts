import {
  AccreditationEvidenceLinkInputSchema,
  AccreditationEvidenceLinkSchema,
  AccreditationEvidenceReviewInputSchema,
  AccreditationSectionInputSchema,
  AccreditationSectionReviewInputSchema,
  AccreditationSelfStudyReportSchema,
  AccreditationSelfStudyStatusInputSchema,
  type AccreditationEvidenceLinkInput,
  type AccreditationEvidenceReviewInput,
  type AccreditationSectionInput,
  type AccreditationSectionReviewInput,
  type AccreditationSelfStudyReport,
  type AccreditationSelfStudyStatusInput,
} from "@nexus/contracts";
import { HttpResponse, http, type JsonBodyType } from "msw";
import {
  ApiFailure,
  apiError,
  entitled,
  failureResponse,
  ofTenant,
  readViewer,
  tenantDate,
  type Viewer,
} from "../context";
import { mockDb } from "../db";
import { applyScenario, readScenario } from "../scenarios";
import { visibleFrameworks } from "./m72";
import { API_BASE, found } from "./route";

const MANAGE = "m72.accreditation.manage";
const EVIDENCE = "/accreditation-evidence-links";
const REPORTS = "/accreditation-self-study-reports";
const INVALID = "Invalid accreditation field";

interface WriteContext {
  readonly viewer: Viewer;
  readonly id: unknown;
  readonly now: Date;
  readonly at: string;
  readonly key: string;
}

type Issue = { readonly path: readonly PropertyKey[] };
type ParseResult<T> =
  | { readonly success: true; readonly data: T }
  | { readonly success: false; readonly error: { readonly issues: readonly Issue[] } };

type WriteStore = {
  readonly replays: Map<string, { readonly body: JsonBodyType; readonly status: number }>;
  readonly clientIds: Map<string, string>;
};
const stores = new WeakMap<object, WriteStore>();

/** Resetting the mock DB replaces the table used as the cache key. */
function store() {
  const table = mockDb.accreditationEvidenceLinks;
  const existing = stores.get(table);
  if (existing) return existing;
  const next: WriteStore = { replays: new Map(), clientIds: new Map() };
  stores.set(table, next);
  return next;
}

function reply(ctx: WriteContext, body: JsonBodyType, status = 200) {
  store().replays.set(ctx.key, { body, status });
  return HttpResponse.json(body, { status });
}

function invalid(paths: readonly string[]) {
  return apiError(
    422,
    "invalid_request",
    paths.map((path) => ({ path, message: INVALID })),
  );
}

function tenantRow<T extends { id: string; tenantId: string }>(
  rows: readonly T[],
  tenantId: string,
  id: unknown,
): T {
  return found(ofTenant(rows, tenantId).find((row) => row.id === id));
}

function activeStaffProfileId({ viewer, now }: WriteContext): string {
  const today = tenantDate(viewer.tenantId, now);
  const profile = ofTenant(mockDb.roleProfiles, viewer.tenantId).find(
    (row) =>
      row.kind === "staff" &&
      row.personId === viewer.personId &&
      row.status === "active" &&
      row.effectiveFrom <= today &&
      (row.effectiveTo === null || row.effectiveTo >= today),
  );
  if (!profile) throw new ApiFailure("forbidden");
  return profile.id;
}

function post<T>(
  path: string,
  input: { safeParse(value: unknown): ParseResult<T> },
  write: (ctx: WriteContext, data: T) => Response,
) {
  return http.post(`*${API_BASE}${path}`, async ({ request, params }) => {
    const early = await applyScenario(readScenario(request));
    if (early) return early;
    try {
      const viewer = readViewer(request);
      if (!entitled(viewer.tenantId, "M72")) throw new ApiFailure("module_disabled");
      if (!viewer.permissions.has(MANAGE)) throw new ApiFailure("forbidden");
      const value = request.headers.get("Idempotency-Key")?.trim();
      if (!value) {
        throw new ApiFailure("invalid_request", [
          { path: "Idempotency-Key", message: "Idempotency-Key is required" },
        ]);
      }

      const pathname = new URL(request.url).pathname;
      const key = JSON.stringify([viewer.tenantId, viewer.userId, pathname, value]);
      const raw: unknown = await request.json().catch(() => undefined);
      const hit = store().replays.get(key);
      if (hit) return HttpResponse.json(hit.body, { status: hit.status });
      const parsed = input.safeParse(raw);
      if (!parsed.success) {
        return invalid(parsed.error.issues.map((issue) => issue.path.join(".") || "body"));
      }
      const now = new Date();
      return write({ viewer, id: params["id"], now, at: now.toISOString(), key }, parsed.data);
    } catch (error) {
      if (error instanceof ApiFailure) return failureResponse(error);
      throw error;
    }
  });
}

type EvidenceSource = { readonly id: string; readonly tenantId: string };

/** Known record-backed evidence kinds in the Stage 5 prototype. */
const evidenceSources = new Map<string, () => readonly EvidenceSource[]>([
  ["M15:program", () => mockDb.programs],
  ["M29:lesson_plan", () => mockDb.lessonPlans],
  ["M29:outcome_framework", () => mockDb.outcomeFrameworks],
  ["M47:position", () => mockDb.positions],
  ["M57:asset", () => mockDb.assets],
  ["M71:research_project", () => mockDb.researchProjects],
  ["M71:research_publication", () => mockDb.researchPublications],
]);

function criterionFramework(viewer: Viewer, criterionId: string) {
  const criterion = found(mockDb.accreditationCriteria.find(({ id }) => id === criterionId));
  return found(visibleFrameworks(viewer).find(({ id }) => id === criterion.frameworkId));
}

function linkEvidence(ctx: WriteContext, { clientId, ...fields }: AccreditationEvidenceLinkInput) {
  const { tenantId, userId } = ctx.viewer;
  const institution = tenantRow(mockDb.institutions, tenantId, fields.institutionId);
  const framework = criterionFramework(ctx.viewer, fields.criterionId);
  const source = evidenceSources.get(`${fields.sourceModule}:${fields.sourceRef.entity}`);
  tenantRow(source?.() ?? [], tenantId, fields.sourceRef.id);

  const dedupeKey = JSON.stringify([tenantId, userId, clientId]);
  const rows = mockDb.accreditationEvidenceLinks;
  const existingId = store().clientIds.get(dedupeKey);
  const existing = rows.find((row) => row.tenantId === tenantId && row.id === existingId);
  if (existing) return reply(ctx, existing);

  if (framework.status !== "active" || !framework.institutionTypes.includes(institution.type)) {
    throw new ApiFailure("conflict");
  }
  const created = AccreditationEvidenceLinkSchema.parse({
    id: `ael-${globalThis.crypto.randomUUID()}`,
    tenantId,
    ...fields,
    fileId: null,
    aiSuggested: false,
    status: "proposed",
    reviewedByStaffProfileId: null,
    reviewedAt: null,
    createdAt: ctx.at,
    updatedAt: ctx.at,
  });
  rows.push(created);
  store().clientIds.set(dedupeKey, created.id);
  return reply(ctx, created, 201);
}

function reviewEvidence(ctx: WriteContext, { decision }: AccreditationEvidenceReviewInput) {
  const rows = mockDb.accreditationEvidenceLinks;
  const row = tenantRow(rows, ctx.viewer.tenantId, ctx.id);
  tenantRow(mockDb.institutions, ctx.viewer.tenantId, row.institutionId);
  criterionFramework(ctx.viewer, row.criterionId);
  if (row.status !== "proposed") throw new ApiFailure("conflict");
  const updated = AccreditationEvidenceLinkSchema.parse({
    ...row,
    status: decision,
    reviewedByStaffProfileId: activeStaffProfileId(ctx),
    reviewedAt: ctx.at,
    updatedAt: ctx.at,
  });
  rows[rows.indexOf(row)] = updated;
  return reply(ctx, updated);
}

function reportFor(ctx: WriteContext) {
  const report = tenantRow(mockDb.accreditationSelfStudyReports, ctx.viewer.tenantId, ctx.id);
  tenantRow(mockDb.institutions, ctx.viewer.tenantId, report.institutionId);
  found(visibleFrameworks(ctx.viewer).find(({ id }) => id === report.frameworkId));
  return report;
}

function updateReport(
  ctx: WriteContext,
  report: AccreditationSelfStudyReport,
  patch: Partial<AccreditationSelfStudyReport>,
) {
  const updated = AccreditationSelfStudyReportSchema.parse({
    ...report,
    ...patch,
    updatedAt: ctx.at,
  });
  const rows = mockDb.accreditationSelfStudyReports;
  rows[rows.indexOf(report)] = updated;
  return reply(ctx, updated);
}

function saveSection(ctx: WriteContext, { criterionId, body }: AccreditationSectionInput) {
  const report = reportFor(ctx);
  if (report.status !== "drafting") throw new ApiFailure("conflict");
  if (
    !mockDb.accreditationCriteria.some(
      (row) => row.id === criterionId && row.frameworkId === report.frameworkId,
    )
  )
    return invalid(["criterionId"]);
  const index = report.sections.findIndex((row) => row.criterionId === criterionId);
  if (index === -1 && report.sections.length >= 100) return invalid(["sections"]);
  const section = {
    criterionId,
    body,
    aiDrafted: false,
    reviewedByStaffProfileId: null,
    reviewedAt: null,
  };
  const sections = [...report.sections];
  if (index === -1) sections.push(section);
  else sections[index] = section;
  return updateReport(ctx, report, { sections });
}

function reviewSection(ctx: WriteContext, { criterionId }: AccreditationSectionReviewInput) {
  const report = reportFor(ctx);
  if (report.status !== "drafting" && report.status !== "in_review") {
    throw new ApiFailure("conflict");
  }
  const index = report.sections.findIndex((row) => row.criterionId === criterionId);
  if (index < 0) return invalid(["criterionId"]);
  const reviewedByStaffProfileId = activeStaffProfileId(ctx);
  const sections = report.sections.map((row, position) =>
    position === index ? { ...row, reviewedByStaffProfileId, reviewedAt: ctx.at } : row,
  );
  return updateReport(ctx, report, { sections });
}

function setStatus(ctx: WriteContext, { status }: AccreditationSelfStudyStatusInput) {
  const report = reportFor(ctx);
  if (
    (report.status === "drafting" && status === "in_review") ||
    (report.status === "in_review" && status === "drafting")
  ) {
    return updateReport(ctx, report, { status });
  }
  if (
    report.status !== "in_review" ||
    status !== "approved" ||
    report.sections.some((row) => row.aiDrafted && row.reviewedByStaffProfileId === null)
  ) {
    throw new ApiFailure("conflict");
  }
  return updateReport(ctx, report, {
    status,
    approvedByStaffProfileId: activeStaffProfileId(ctx),
    approvedAt: ctx.at,
  });
}

export const m72WriteHandlers = [
  post(EVIDENCE, AccreditationEvidenceLinkInputSchema, linkEvidence),
  post(`${EVIDENCE}/:id/review`, AccreditationEvidenceReviewInputSchema, reviewEvidence),
  post(`${REPORTS}/:id/sections`, AccreditationSectionInputSchema, saveSection),
  post(`${REPORTS}/:id/sections/review`, AccreditationSectionReviewInputSchema, reviewSection),
  post(`${REPORTS}/:id/status`, AccreditationSelfStudyStatusInputSchema, setStatus),
];
