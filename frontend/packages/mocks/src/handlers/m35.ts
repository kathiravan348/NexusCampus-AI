import {
  LearningPathSchema,
  MasteryRecordSchema,
  TutorMessageSchema,
  TutorSessionSchema,
  TutorSettingsInputSchema,
  TutorSettingsSchema,
  pageSchema,
  type CourseSpace,
  type TutorSettings,
} from "@nexus/contracts";
import { http } from "msw";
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
import { applyScenario, readScenario } from "../scenarios";
import { API_BASE, found, get, list, ok, param } from "./route";

const MASTERY = { module: "M35", permission: "m35.mastery.read" } as const;
const MANAGE = { module: "M35", permission: "m35.tutor.manage" } as const;
const TRANSCRIPT = { module: "M35", permission: "m35.transcript.read" } as const;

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

function outcomesOfSpace(tenantId: string, courseSpaceId: string): Set<string> {
  const ids = new Set<string>();
  for (const mod of ofTenant(mockDb.courseModules, tenantId)) {
    if (mod.courseSpaceId !== courseSpaceId) continue;
    for (const outcomeId of mod.outcomeIds) ids.add(outcomeId);
  }
  return ids;
}

function m35Access(viewer: Viewer) {
  const { tenantId, personId, permissions } = viewer;
  const staffIds = new Set(
    ofTenant(mockDb.roleProfiles, tenantId)
      .filter((row) => row.kind === "staff" && row.personId === personId)
      .map((row) => row.id),
  );
  const learners = ofTenant(mockDb.learners, tenantId);
  const ownIds = new Set(learners.filter((row) => row.personId === personId).map((row) => row.id));
  const all = permissions.has("m35.tutor.manage") && (ownIds.size === 0 || staffIds.size > 0);
  const tenantSpaces = ofTenant(mockDb.courseSpaces, tenantId);
  const staffSpaces = tenantSpaces.filter(
    (space) => all || space.staffProfileIds.some((id) => staffIds.has(id)),
  );
  const learnerIds = all
    ? new Set(learners.map((row) => row.id))
    : learnersOfSpaces(tenantId, staffSpaces);
  for (const id of ownIds) learnerIds.add(id);

  // Transcript lists and messages retain their staff-space scope.
  const spaceIds = new Set(staffSpaces.map((space) => space.id));
  const enrolments = ofTenant(mockDb.enrolments, tenantId).filter(
    (row) => ownIds.has(row.learnerId) && row.status === "active",
  );
  const spaces = tenantSpaces.filter(
    (space) =>
      spaceIds.has(space.id) ||
      enrolments.some(
        (row) =>
          row.classGroupId !== null &&
          space.classGroupIds.includes(row.classGroupId) &&
          (space.academicYearId === null || space.academicYearId === row.academicYearId),
      ),
  );
  const spaceById = (id: string | undefined) => found(spaces.find((space) => space.id === id));
  const checkLearner = (id: string) => {
    if (!learnerIds.has(id)) throw new ApiFailure("not_found");
  };
  return { spaceIds, spaceById, learnerIds, checkLearner };
}

function tutorSpace(tenantId: string, id: unknown) {
  return found(ofTenant(mockDb.courseSpaces, tenantId).find((row) => row.id === id));
}

function activeStaffProfile(viewer: Viewer) {
  const today = tenantDate(viewer.tenantId);
  const staff = ofTenant(mockDb.roleProfiles, viewer.tenantId).find(
    (row) =>
      row.kind === "staff" &&
      row.personId === viewer.personId &&
      row.status === "active" &&
      row.effectiveFrom <= today &&
      (row.effectiveTo === null || row.effectiveTo >= today),
  );
  if (!staff) throw new ApiFailure("forbidden");
  return staff;
}

// Keep each successful response for replay while its course space is in the mock DB.
const tutorReceipts = new WeakMap<CourseSpace, Map<string, TutorSettings>>();

async function saveTutorSettings(request: Request, id: unknown) {
  const early = await applyScenario(readScenario(request));
  if (early) return early;

  try {
    const viewer = readViewer(request);
    const { tenantId } = viewer;
    if (!entitled(tenantId, MANAGE.module)) throw new ApiFailure("module_disabled");
    if (!viewer.permissions.has(MANAGE.permission)) throw new ApiFailure("forbidden");
    const key = request.headers.get("Idempotency-Key");
    if (!key) throw new ApiFailure("invalid_request");
    const space = tutorSpace(tenantId, id);
    const staffId = activeStaffProfile(viewer).id;
    const receiptKey = JSON.stringify([staffId, key]);
    const raw: unknown = await request.json().catch(() => undefined);

    const receipts = tutorReceipts.get(space) ?? new Map<string, TutorSettings>();
    const replay = receipts.get(receiptKey);
    if (replay) return ok(TutorSettingsSchema, replay);
    const input = TutorSettingsInputSchema.safeParse(raw);
    if (!input.success) {
      return apiError(
        422,
        "invalid_request",
        input.error.issues.map((issue) => ({
          path: issue.path.join(".") || "body",
          message: "Invalid tutor settings field",
        })),
      );
    }

    const ai = mockDb.aiSettings.find((row) => row.tenantId === tenantId);
    if (
      input.data.enabled &&
      (!ai?.enabled || ai.modules["M35"] !== true || ai.blockedModules.includes("M35"))
    ) {
      throw new ApiFailure("conflict");
    }
    const publishedIds = new Set(
      ofTenant(mockDb.contentItems, tenantId)
        .filter((row) => row.status === "published")
        .map((row) => row.id),
    );
    const invalidSources = input.data.sourceContentIds.flatMap((contentId, index) =>
      publishedIds.has(contentId)
        ? []
        : [{ path: `sourceContentIds.${index}`, message: "Invalid tutor settings field" }],
    );
    if (invalidSources.length > 0) return apiError(422, "invalid_request", invalidSources);

    const updated: TutorSettings = {
      ...input.data,
      tenantId,
      courseSpaceId: space.id,
      updatedByStaffProfileId: staffId,
      updatedAt: new Date().toISOString(),
    };
    const response = ok(TutorSettingsSchema, updated);
    const index = mockDb.tutorSettings.findIndex(
      (row) => row.tenantId === tenantId && row.courseSpaceId === space.id,
    );
    if (index === -1) mockDb.tutorSettings.push(updated);
    else mockDb.tutorSettings[index] = updated;
    receipts.set(receiptKey, updated);
    tutorReceipts.set(space, receipts);
    return response;
  } catch (error) {
    if (error instanceof ApiFailure) return failureResponse(error);
    throw error;
  }
}

export const m35Handlers = [
  get("/mastery", MASTERY, (ctx) => {
    const { tenantId } = ctx.viewer;
    const { spaceById, learnerIds, checkLearner } = m35Access(ctx.viewer);
    const learnerId = param(ctx.url, "learnerId");
    const courseSpaceId = param(ctx.url, "courseSpaceId");
    if (learnerId !== null) checkLearner(learnerId);
    const space = courseSpaceId === null ? null : spaceById(courseSpaceId);
    const spaceLearners = space === null ? null : learnersOfSpaces(tenantId, [space]);
    const spaceOutcomes = space === null ? null : outcomesOfSpace(tenantId, space.id);
    const rows = ofTenant(mockDb.masteryRecords, tenantId).filter(
      (row) =>
        learnerIds.has(row.learnerId) &&
        (learnerId === null || row.learnerId === learnerId) &&
        (spaceLearners === null || spaceLearners.has(row.learnerId)) &&
        (spaceOutcomes === null || spaceOutcomes.has(row.outcomeId)),
    );
    return list(ctx, rows, pageSchema(MasteryRecordSchema));
  }),
  get("/learning-paths", MASTERY, (ctx) => {
    const { tenantId } = ctx.viewer;
    const { learnerIds, checkLearner } = m35Access(ctx.viewer);
    const learnerId = param(ctx.url, "learnerId");
    if (learnerId !== null) checkLearner(learnerId);
    const rows = ofTenant(mockDb.learningPaths, tenantId).filter(
      (r) => learnerIds.has(r.learnerId) && (learnerId === null || r.learnerId === learnerId),
    );
    return list(ctx, rows, pageSchema(LearningPathSchema));
  }),
  get("/course-spaces/:id/tutor", MANAGE, (ctx) => {
    const { tenantId } = ctx.viewer;
    const space = tutorSpace(tenantId, ctx.params["id"]);
    const settings = found(
      ofTenant(mockDb.tutorSettings, tenantId).find((row) => row.courseSpaceId === space.id),
    );
    return ok(TutorSettingsSchema, settings);
  }),
  http.put(`*${API_BASE}/course-spaces/:id/tutor`, ({ request, params }) =>
    saveTutorSettings(request, params["id"]),
  ),
  get("/tutor-sessions", TRANSCRIPT, (ctx) => {
    const { tenantId } = ctx.viewer;
    const { spaceIds, spaceById } = m35Access(ctx.viewer);
    const courseSpaceId = param(ctx.url, "courseSpaceId");
    if (courseSpaceId !== null) spaceById(courseSpaceId);
    const rows = ofTenant(mockDb.tutorSessions, tenantId).filter(
      (row) =>
        spaceIds.has(row.courseSpaceId) &&
        (courseSpaceId === null || row.courseSpaceId === courseSpaceId),
    );
    return list(ctx, rows, pageSchema(TutorSessionSchema));
  }),
  get("/tutor-sessions/:id/messages", TRANSCRIPT, (ctx) => {
    const { tenantId } = ctx.viewer;
    const { spaceIds } = m35Access(ctx.viewer);
    const session = found(
      ofTenant(mockDb.tutorSessions, tenantId).find(
        (row) => row.id === ctx.params["id"] && spaceIds.has(row.courseSpaceId),
      ),
    );
    if (!session.transcriptsVisibleToStaff && !session.flaggedForReview) {
      throw new ApiFailure("forbidden");
    }
    const rows = ofTenant(mockDb.tutorMessages, tenantId).filter(
      (row) => row.sessionId === session.id,
    );
    return list(ctx, rows, pageSchema(TutorMessageSchema));
  }),
];
