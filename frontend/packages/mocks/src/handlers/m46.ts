import {
  EngagementSnapshotSchema,
  InterventionCreateSchema,
  InterventionSchema,
  InterventionUpdateSchema,
  RiskLevelSchema,
  RiskReviewInputSchema,
  RiskScoreSchema,
  pageSchema,
  type CourseSpace,
  type Intervention,
  type RiskScore,
} from "@nexus/contracts";
import { HttpResponse, http } from "msw";
import {
  ApiFailure,
  apiError,
  entitled,
  failureResponse,
  ofTenant,
  readViewer,
  type Viewer,
  tenantDate,
} from "../context";
import { mockDb } from "../db";
import { DEMO_NOW } from "../fixtures/compliance";
import { applyScenario, readScenario } from "../scenarios";
import { learnersAt } from "./places";
import { API_BASE, found, get, list, ok, param } from "./route";

const M = { module: "M46", permission: "m46.risk.read" } as const;
const MANAGE = "m46.intervention.manage";
const DEMO_NOW_MS = Date.parse(DEMO_NOW);

function isActiveRiskScore(row: RiskScore): boolean {
  return Date.parse(row.validUntil) >= DEMO_NOW_MS;
}

function learnersOfSpaces(tenantId: string, spaces: readonly CourseSpace[]): Set<string> {
  const ids = new Set<string>();
  const enrolments = ofTenant(mockDb.enrolments, tenantId);
  for (const space of spaces) {
    for (const row of enrolments) {
      if (
        row.classGroupId !== null &&
        space.classGroupIds.includes(row.classGroupId) &&
        (space.academicYearId === null || row.academicYearId === space.academicYearId)
      ) {
        ids.add(row.learnerId);
      }
    }
  }
  return ids;
}

function isActiveStaff(row: (typeof mockDb.roleProfiles)[number], today: string): boolean {
  return (
    row.kind === "staff" &&
    row.status === "active" &&
    row.effectiveFrom <= today &&
    (row.effectiveTo === null || row.effectiveTo >= today)
  );
}

function m46Access(viewer: Viewer, today?: string) {
  const { tenantId, personId } = viewer;
  const staffIds = new Set(
    ofTenant(mockDb.roleProfiles, tenantId)
      .filter(
        (row) =>
          row.kind === "staff" &&
          row.personId === personId &&
          (today === undefined || isActiveStaff(row, today)),
      )
      .map((row) => row.id),
  );
  const spaces = ofTenant(mockDb.courseSpaces, tenantId).filter((space) =>
    space.staffProfileIds.some((id) => staffIds.has(id)),
  );
  const managed = learnersAt(viewer, MANAGE);
  const learnerIds = new Set([...managed, ...learnersOfSpaces(tenantId, spaces)]);
  const checkLearner = (id: string) => {
    if (!learnerIds.has(id)) throw new ApiFailure("not_found");
  };
  return { learnerIds, managed, checkLearner };
}

type WriteRow = RiskScore | Intervention;
const writeKeys = new WeakMap<WriteRow, Set<string>>();

function writeKey(request: Request, viewer: Viewer): string {
  const key = request.headers.get("Idempotency-Key")?.trim();
  if (!key) {
    throw new ApiFailure("invalid_request", [
      { path: "Idempotency-Key", message: "Idempotency-Key is required" },
    ]);
  }
  return JSON.stringify([viewer.tenantId, viewer.userId, new URL(request.url).pathname, key]);
}

function save<T extends WriteRow>(rows: T[], key: string, row: T, previous?: T): Response {
  const keys = (previous && writeKeys.get(previous)) ?? new Set<string>();
  keys.add(key);
  writeKeys.set(row, keys);
  if (previous) rows[rows.indexOf(previous)] = row;
  else rows.push(row);
  return HttpResponse.json(row, { status: previous ? 200 : 201 });
}

function invalidFields(...paths: string[]): Response {
  const details = paths.map((path) => ({ path, message: "Invalid early warning field" }));
  return apiError(422, "invalid_request", details);
}

function invalidBody(error: { issues: readonly { path: readonly PropertyKey[] }[] }): Response {
  return invalidFields(...error.issues.map((issue) => issue.path.join(".") || "body"));
}

interface WriteContext {
  viewer: Viewer;
  staffId: string;
  now: string;
  today: string;
  raw: unknown;
  checkLearner: (id: string) => void;
}

async function writeM46(
  request: Request,
  needsManage: boolean,
  action: (ctx: WriteContext) => Response,
): Promise<Response> {
  const early = await applyScenario(readScenario(request));
  if (early) return early;

  try {
    const viewer = readViewer(request);
    if (!entitled(viewer.tenantId, M.module)) throw new ApiFailure("module_disabled");
    if (!viewer.permissions.has(M.permission)) throw new ApiFailure("forbidden");

    const today = tenantDate(viewer.tenantId);
    const staff = ofTenant(mockDb.roleProfiles, viewer.tenantId).find(
      (row) => row.personId === viewer.personId && isActiveStaff(row, today),
    );
    if (!staff || (needsManage && !viewer.permissions.has(MANAGE))) {
      throw new ApiFailure("forbidden");
    }
    const raw: unknown = await request.json().catch(() => undefined);
    const { learnerIds, managed } = m46Access(viewer, today);
    const checkLearner = (id: string) => {
      if (!(needsManage ? managed : learnerIds).has(id)) throw new ApiFailure("not_found");
    };
    const now = new Date().toISOString();
    return action({ viewer, staffId: staff.id, now, today, raw, checkLearner });
  } catch (error) {
    if (error instanceof ApiFailure) return failureResponse(error);
    throw error;
  }
}

export const m46Handlers = [
  http.post(`*${API_BASE}/risk-scores/:id/review`, ({ request, params }) =>
    writeM46(request, false, ({ viewer, staffId, now, raw, checkLearner }) => {
      const rows = mockDb.riskScores;
      const score = found(ofTenant(rows, viewer.tenantId).find((row) => row.id === params["id"]));
      checkLearner(score.learnerId);
      const key = writeKey(request, viewer);
      if (writeKeys.get(score)?.has(key)) return HttpResponse.json(score);
      if (!isActiveRiskScore(score) || score.status !== "open") throw new ApiFailure("conflict");
      const parsed = RiskReviewInputSchema.safeParse(raw);
      if (!parsed.success) return invalidBody(parsed.error);
      const reviewed = RiskScoreSchema.safeParse({
        ...score,
        ...parsed.data,
        reviewedByStaffProfileId: staffId,
        reviewedAt: now,
      });
      if (!reviewed.success) return invalidBody(reviewed.error);
      return save(rows, key, reviewed.data, score);
    }),
  ),
  http.post(`*${API_BASE}/interventions`, ({ request }) =>
    writeM46(request, true, ({ viewer, staffId, now, today, raw, checkLearner }) => {
      const learnerId = InterventionCreateSchema.shape.learnerId.safeParse(
        typeof raw === "object" && raw !== null && "learnerId" in raw ? raw.learnerId : undefined,
      );
      if (learnerId.success) checkLearner(learnerId.data);
      const key = writeKey(request, viewer);
      const rows = mockDb.interventions;
      const saved = rows.find((row) => writeKeys.get(row)?.has(key));
      if (saved) return HttpResponse.json(saved);
      const parsed = InterventionCreateSchema.safeParse(raw);
      if (!parsed.success) return invalidBody(parsed.error);
      const input = parsed.data;
      const { tenantId } = viewer;
      if (
        input.riskScoreId !== null &&
        !ofTenant(mockDb.riskScores, tenantId).some(
          (row) =>
            row.id === input.riskScoreId &&
            row.learnerId === input.learnerId &&
            isActiveRiskScore(row),
        )
      ) {
        return invalidFields("riskScoreId");
      }
      if (
        !ofTenant(mockDb.roleProfiles, tenantId).some(
          (row) => row.id === input.ownerStaffProfileId && isActiveStaff(row, today),
        )
      ) {
        return invalidFields("ownerStaffProfileId");
      }

      const intervention = InterventionSchema.safeParse({
        ...input,
        id: `intervention-${globalThis.crypto.randomUUID()}`,
        tenantId,
        createdByStaffProfileId: staffId,
        status: "planned",
        outcome: null,
        createdAt: now,
        updatedAt: now,
      });
      if (!intervention.success) return invalidBody(intervention.error);
      return save(rows, key, intervention.data);
    }),
  ),
  http.patch(`*${API_BASE}/interventions/:id`, ({ request, params }) =>
    writeM46(request, true, ({ viewer, now, raw, checkLearner }) => {
      const rows = mockDb.interventions;
      const intervention = found(
        ofTenant(rows, viewer.tenantId).find((row) => row.id === params["id"]),
      );
      checkLearner(intervention.learnerId);
      const key = writeKey(request, viewer);
      if (writeKeys.get(intervention)?.has(key)) return HttpResponse.json(intervention);
      if (intervention.status === "completed" || intervention.status === "cancelled") {
        throw new ApiFailure("conflict");
      }
      const parsed = InterventionUpdateSchema.safeParse(raw);
      if (!parsed.success) return invalidBody(parsed.error);
      const updated = InterventionSchema.safeParse({
        ...intervention,
        ...parsed.data,
        updatedAt: now,
      });
      if (!updated.success) return invalidBody(updated.error);
      return save(rows, key, updated.data, intervention);
    }),
  ),
  get("/engagement", M, (ctx) => {
    const { learnerIds, checkLearner } = m46Access(ctx.viewer);
    const learnerId = param(ctx.url, "learnerId");
    if (learnerId !== null) checkLearner(learnerId);
    const rows = ofTenant(mockDb.engagementSnapshots, ctx.viewer.tenantId).filter(
      (r) => learnerIds.has(r.learnerId) && (learnerId === null || r.learnerId === learnerId),
    );
    return list(ctx, rows, pageSchema(EngagementSnapshotSchema));
  }),
  get("/risk-scores", M, (ctx) => {
    const { learnerIds, checkLearner } = m46Access(ctx.viewer);
    const learnerId = param(ctx.url, "learnerId");
    if (learnerId !== null) checkLearner(learnerId);
    const levelParam = param(ctx.url, "level");
    const parsedLevel = levelParam === null ? null : RiskLevelSchema.safeParse(levelParam);
    if (parsedLevel !== null && !parsedLevel.success) {
      throw new ApiFailure("invalid_request", [
        { path: "level", message: "must be low, medium, or high" },
      ]);
    }
    const level = parsedLevel?.data ?? null;
    const rows = ofTenant(mockDb.riskScores, ctx.viewer.tenantId).filter(
      (row) =>
        isActiveRiskScore(row) &&
        learnerIds.has(row.learnerId) &&
        (learnerId === null || row.learnerId === learnerId) &&
        (level === null || row.level === level),
    );
    return list(ctx, rows, pageSchema(RiskScoreSchema));
  }),
  get("/risk-scores/:id", M, (ctx) => {
    const { learnerIds } = m46Access(ctx.viewer);
    const score = found(
      ofTenant(mockDb.riskScores, ctx.viewer.tenantId).find(
        (row) =>
          row.id === ctx.params["id"] && isActiveRiskScore(row) && learnerIds.has(row.learnerId),
      ),
    );
    return ok(RiskScoreSchema, score);
  }),
  get("/interventions", M, (ctx) => {
    const { learnerIds, checkLearner } = m46Access(ctx.viewer);
    const learnerId = param(ctx.url, "learnerId");
    if (learnerId !== null) checkLearner(learnerId);
    const rows = ofTenant(mockDb.interventions, ctx.viewer.tenantId).filter(
      (r) => learnerIds.has(r.learnerId) && (learnerId === null || r.learnerId === learnerId),
    );
    return list(ctx, rows, pageSchema(InterventionSchema));
  }),
];
