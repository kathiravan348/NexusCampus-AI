import {
  DaySummarySchema,
  DiaryEntryInputSchema,
  DiaryEntrySchema,
  IsoDateSchema,
  MilestoneProgressSchema,
  ObservationSchema,
  PickupCheckSchema,
  RatioSnapshotSchema,
  pageSchema,
} from "@nexus/contracts";
import { HttpResponse, http } from "msw";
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
import { API_BASE, get, list, param } from "./route";

const DIARY = { module: "M37", permission: "m37.diary.read" } as const;
const RECORD = "m37.diary.record";
const PICKUP = { module: "M37", permission: "m37.pickup.check" } as const;

/** Learner IDs the viewer owns as a guardian (via M14 links) or as a learner themselves. */
export function ownLearnerIds(viewer: Viewer): Set<string> {
  const personIds = new Set<string>([viewer.personId]);
  for (const rel of ofTenant(mockDb.guardianRelationships, viewer.tenantId)) {
    if (rel.guardianPersonId === viewer.personId) {
      personIds.add(rel.learnerPersonId);
    }
  }
  return new Set(
    ofTenant(mockDb.learners, viewer.tenantId)
      .filter((learner) => personIds.has(learner.personId))
      .map((learner) => learner.id),
  );
}

function dateParam(url: URL): string | null {
  const value = param(url, "date");
  if (value === null) return null;
  const parsed = IsoDateSchema.safeParse(value);
  if (!parsed.success) {
    throw new ApiFailure("invalid_request", [{ path: "date", message: "must be YYYY-MM-DD" }]);
  }
  return parsed.data;
}

function m37Scope(viewer: Viewer) {
  const isStaff = viewer.permissions.has(RECORD) || viewer.permissions.has("m37.pickup.check");
  const learnerIds = isStaff
    ? new Set(ofTenant(mockDb.learners, viewer.tenantId).map((row) => row.id))
    : ownLearnerIds(viewer);
  const checkLearner = (id: string) => {
    if (!learnerIds.has(id)) throw new ApiFailure("not_found");
  };
  return { isStaff, learnerIds, checkLearner };
}

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const INVALID_FIELD = "Invalid diary entry field";

async function recordDiaryEntry(request: Request): Promise<Response> {
  const early = await applyScenario(readScenario(request));
  if (early) return early;

  try {
    const viewer = readViewer(request);
    const { tenantId } = viewer;
    if (!entitled(tenantId, "M37")) throw new ApiFailure("module_disabled");
    if (!viewer.permissions.has(RECORD)) throw new ApiFailure("forbidden");

    const now = new Date();
    const createdAt = now.toISOString();
    const today = tenantDate(tenantId, now);
    const staff = ofTenant(mockDb.roleProfiles, tenantId).find(
      (row) =>
        row.kind === "staff" &&
        row.personId === viewer.personId &&
        row.status === "active" &&
        row.effectiveFrom <= today &&
        (row.effectiveTo === null || row.effectiveTo >= today),
    );
    if (!staff) throw new ApiFailure("forbidden");
    if (!request.headers.get("Idempotency-Key")?.trim()) {
      throw new ApiFailure("invalid_request", [
        { path: "Idempotency-Key", message: "Idempotency-Key is required" },
      ]);
    }

    const raw: unknown = await request.json().catch(() => undefined);
    if (typeof raw === "object" && raw !== null && "clientId" in raw) {
      const { clientId } = raw;
      const saved = mockDb.diaryEntries.find(
        (row) => row.tenantId === tenantId && row.clientId === clientId,
      );
      if (saved) return HttpResponse.json(saved, { status: 200 });
    }

    const parsed = DiaryEntryInputSchema.safeParse(raw);
    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: INVALID_FIELD,
      }));
      return apiError(422, "invalid_request", details);
    }

    const input = parsed.data;
    m37Scope(viewer).checkLearner(input.learnerId);
    const age = now.getTime() - Date.parse(input.occurredAt);
    if (age < -5 * MINUTE_MS || age > 7 * DAY_MS) {
      return apiError(422, "invalid_request", [{ path: "occurredAt", message: INVALID_FIELD }]);
    }

    const entry = DiaryEntrySchema.parse({
      ...input,
      id: `diary-${globalThis.crypto.randomUUID()}`,
      tenantId,
      date: tenantDate(tenantId, input.occurredAt),
      recordedByStaffProfileId: staff.id,
      createdAt,
    });
    mockDb.diaryEntries.push(entry);
    return HttpResponse.json(entry, { status: 201 });
  } catch (error) {
    if (error instanceof ApiFailure) return failureResponse(error);
    throw error;
  }
}

export const m37Handlers = [
  http.post(`*${API_BASE}/diary-entries`, ({ request }) => recordDiaryEntry(request)),
  get("/diary-entries", DIARY, (ctx) => {
    const { isStaff, learnerIds, checkLearner } = m37Scope(ctx.viewer);
    const learnerId = param(ctx.url, "learnerId");
    if (learnerId !== null) checkLearner(learnerId);
    const date = dateParam(ctx.url);
    const rows = ofTenant(mockDb.diaryEntries, ctx.viewer.tenantId).filter(
      (row) =>
        learnerIds.has(row.learnerId) &&
        (isStaff || row.sharedWithFamily) &&
        (learnerId === null || row.learnerId === learnerId) &&
        (date === null || row.date === date),
    );
    return list(ctx, rows, pageSchema(DiaryEntrySchema));
  }),
  get("/observations", DIARY, (ctx) => {
    const { isStaff, learnerIds, checkLearner } = m37Scope(ctx.viewer);
    const learnerId = param(ctx.url, "learnerId");
    if (learnerId !== null) checkLearner(learnerId);
    const rows = ofTenant(mockDb.observations, ctx.viewer.tenantId)
      .filter(
        (row) =>
          (isStaff || row.sharedWithFamily) &&
          row.learnerIds.some((id) => learnerIds.has(id)) &&
          (learnerId === null || row.learnerIds.includes(learnerId)),
      )
      .map((row) =>
        isStaff ? row : { ...row, learnerIds: row.learnerIds.filter((id) => learnerIds.has(id)) },
      );
    return list(ctx, rows, pageSchema(ObservationSchema));
  }),
  get("/milestone-progress", DIARY, (ctx) => {
    const { learnerIds, checkLearner } = m37Scope(ctx.viewer);
    const learnerId = param(ctx.url, "learnerId");
    if (learnerId !== null) checkLearner(learnerId);
    const rows = ofTenant(mockDb.milestoneProgress, ctx.viewer.tenantId).filter(
      (row) => learnerIds.has(row.learnerId) && (learnerId === null || row.learnerId === learnerId),
    );
    return list(ctx, rows, pageSchema(MilestoneProgressSchema));
  }),
  get("/day-summaries", DIARY, (ctx) => {
    const { isStaff, learnerIds, checkLearner } = m37Scope(ctx.viewer);
    const learnerId = param(ctx.url, "learnerId");
    if (learnerId !== null) checkLearner(learnerId);
    const rows = ofTenant(mockDb.daySummaries, ctx.viewer.tenantId).filter(
      (row) =>
        learnerIds.has(row.learnerId) &&
        (isStaff || row.status === "sent") &&
        (learnerId === null || row.learnerId === learnerId),
    );
    return list(ctx, rows, pageSchema(DaySummarySchema));
  }),
  get("/pickup-checks", PICKUP, (ctx) => {
    const tenantLearnerIds = new Set(
      ofTenant(mockDb.learners, ctx.viewer.tenantId).map((row) => row.id),
    );
    const learnerId = param(ctx.url, "learnerId");
    if (learnerId !== null && !tenantLearnerIds.has(learnerId)) {
      throw new ApiFailure("not_found");
    }
    const date = dateParam(ctx.url);
    const rows = ofTenant(mockDb.pickupChecks, ctx.viewer.tenantId).filter(
      (row) =>
        (learnerId === null || row.learnerId === learnerId) && (date === null || row.date === date),
    );
    return list(ctx, rows, pageSchema(PickupCheckSchema));
  }),
  get("/ratio-snapshots", PICKUP, (ctx) => {
    const rows = ofTenant(mockDb.ratioSnapshots, ctx.viewer.tenantId);
    return list(ctx, rows, pageSchema(RatioSnapshotSchema));
  }),
];
