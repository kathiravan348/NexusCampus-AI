import {
  EmploymentStatusInputSchema,
  InterviewOutcomeInputSchema,
  InterviewSchema,
  JobPostSchema,
  OnboardingTaskSchema,
  PositionSchema,
  PositionStatusInputSchema,
  StaffEmploymentSchema,
  type EmploymentStatus,
  type PositionStatus,
  type RoleProfile,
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
import { allowedAt } from "./m02Granting";
import { API_BASE, found } from "./route";

/**
 * M47 staff and hiring writes (NEX-416, D140, D162): onboarding completion, position and
 * employment status transitions, job post publish / close, and interview outcomes.
 * Online only (L1); every write requires an `Idempotency-Key`.
 */

export const STAFF_MANAGE = "m47.staff.manage";
const RECRUITMENT_MANAGE = "m47.recruitment.manage";
export const INVALID_FIELD = "Invalid HR or recruitment field";

const POSITION_NEXT: Readonly<Record<PositionStatus, readonly PositionStatus[]>> = {
  open: ["frozen", "closed"],
  frozen: ["open", "closed"],
  closed: [],
};

const EMPLOYMENT_NEXT: Readonly<Record<EmploymentStatus, readonly EmploymentStatus[]>> = {
  onboarding: ["active"],
  active: ["on_notice", "left"],
  on_notice: ["left"],
  left: [],
};

/** Idempotency replay map keyed per mockDb table so `resetMockDb()` clears replays too. */
const replayCache = new WeakMap<object, Map<string, JsonBodyType>>();

export interface WriteContext {
  readonly viewer: Viewer;
  readonly now: Date;
  readonly raw: unknown;
  readonly key: () => string;
}

export function replaysFor(table: object): Map<string, JsonBodyType> {
  let map = replayCache.get(table);
  if (!map) {
    map = new Map<string, JsonBodyType>();
    replayCache.set(table, map);
  }
  return map;
}

export function invalidBody(error: {
  issues: readonly { path: readonly PropertyKey[] }[];
}): Response {
  const details = error.issues.map((issue) => ({
    path: issue.path.join(".") || "body",
    message: INVALID_FIELD,
  }));
  return apiError(422, "invalid_request", details);
}

function ownActiveStaffProfileId(viewer: Viewer, now: Date): string | null {
  const today = tenantDate(viewer.tenantId, now);
  return (
    ofTenant(mockDb.roleProfiles, viewer.tenantId).find(
      (profile) =>
        profile.kind === "staff" &&
        profile.personId === viewer.personId &&
        profile.status === "active" &&
        profile.effectiveFrom <= today &&
        (profile.effectiveTo === null || profile.effectiveTo >= today),
    )?.id ?? null
  );
}

function saveRow<T extends JsonBodyType>(table: T[], previous: T, next: T, key: string): Response {
  table[table.indexOf(previous)] = next;
  replaysFor(table).set(key, next);
  return HttpResponse.json(next);
}

export async function writeM47(
  request: Request,
  permission: string,
  action: (ctx: WriteContext) => Response,
): Promise<Response> {
  const early = await applyScenario(readScenario(request));
  if (early) return early;

  try {
    const viewer = readViewer(request);
    if (!entitled(viewer.tenantId, "M47")) throw new ApiFailure("module_disabled");
    if (!viewer.permissions.has(permission)) throw new ApiFailure("forbidden");
    const now = new Date();
    const key = () => {
      const value = request.headers.get("Idempotency-Key")?.trim();
      if (!value) {
        throw new ApiFailure("invalid_request", [
          { path: "Idempotency-Key", message: "Idempotency-Key is required" },
        ]);
      }
      return JSON.stringify([viewer.tenantId, viewer.userId, new URL(request.url).pathname, value]);
    };
    const raw: unknown = await request.json().catch(() => undefined);
    return action({ viewer, now, raw, key });
  } catch (error) {
    if (error instanceof ApiFailure) return failureResponse(error);
    throw error;
  }
}

function completeOnboardingTask(ctx: WriteContext, taskId: unknown): Response {
  const staffProfileId = ownActiveStaffProfileId(ctx.viewer, ctx.now);
  if (staffProfileId === null) throw new ApiFailure("forbidden");

  const task = found(
    ofTenant(mockDb.onboardingTasks, ctx.viewer.tenantId).find((row) => row.id === taskId),
  );
  const key = ctx.key();
  const cached = replaysFor(mockDb.onboardingTasks).get(key);
  if (cached !== undefined) return HttpResponse.json(cached);
  if (task.doneAt !== null) throw new ApiFailure("conflict");

  const next = OnboardingTaskSchema.parse({
    ...task,
    doneAt: ctx.now.toISOString(),
    doneByStaffProfileId: staffProfileId,
  });
  return saveRow(mockDb.onboardingTasks, task, next, key);
}

function setPositionStatus(ctx: WriteContext, positionId: unknown): Response {
  const position = found(
    ofTenant(mockDb.positions, ctx.viewer.tenantId).find(
      (row) =>
        row.id === positionId &&
        allowedAt(ctx.viewer, STAFF_MANAGE, row.institutionId, row.campusId),
    ),
  );
  const key = ctx.key();
  const cached = replaysFor(mockDb.positions).get(key);
  if (cached !== undefined) return HttpResponse.json(cached);

  const parsed = PositionStatusInputSchema.safeParse(ctx.raw);
  if (!parsed.success) return invalidBody(parsed.error);
  if (!POSITION_NEXT[position.status].includes(parsed.data.status)) {
    throw new ApiFailure("conflict");
  }

  const next = PositionSchema.parse({
    ...position,
    status: parsed.data.status,
    updatedAt: ctx.now.toISOString(),
  });
  return saveRow(mockDb.positions, position, next, key);
}

/** The staff profile, if the viewer may manage staff where that person works. */
export function managedStaff(viewer: Viewer, profileId: string): RoleProfile | undefined {
  return ofTenant(mockDb.roleProfiles, viewer.tenantId).find(
    (row) =>
      row.id === profileId &&
      row.kind === "staff" &&
      allowedAt(viewer, STAFF_MANAGE, row.institutionId, row.campusId),
  );
}

/** Changes the row in place: the table keeps its identity, which the replays are kept by. */
export function replaceRow<T extends { readonly id: string }>(table: T[], row: T) {
  table[table.findIndex((item) => item.id === row.id)] = row;
}

/** `filledCount` follows the records that are active or on notice. */
export function refreshFilled(...positionIds: readonly (string | null)[]) {
  mockDb.positions.forEach((row, index) => {
    if (!positionIds.includes(row.id)) return;
    const filled = mockDb.staffEmployments.filter(
      (item) => item.positionId === row.id && ["active", "on_notice"].includes(item.status),
    ).length;
    mockDb.positions[index] = { ...row, filledCount: Math.min(filled, row.headcount) };
  });
}

/** The staff profile ends with the employment, so the person no longer acts as staff after that day. */
function endProfile(profile: RoleProfile, endDate: string) {
  const lastDay = endDate > profile.effectiveFrom ? endDate : profile.effectiveFrom;
  if (profile.effectiveTo !== null && profile.effectiveTo <= lastDay) return;
  replaceRow(mockDb.roleProfiles, { ...profile, effectiveTo: lastDay });
}

function setEmploymentStatus(ctx: WriteContext, employmentId: unknown): Response {
  const employment = found(
    ofTenant(mockDb.staffEmployments, ctx.viewer.tenantId).find((row) => row.id === employmentId),
  );
  const profile = found(managedStaff(ctx.viewer, employment.staffProfileId));
  const key = ctx.key();
  const cached = replaysFor(mockDb.staffEmployments).get(key);
  if (cached !== undefined) return HttpResponse.json(cached);

  const parsed = EmploymentStatusInputSchema.safeParse(ctx.raw);
  if (!parsed.success) return invalidBody(parsed.error);
  const { status, leftReason, endDate } = parsed.data;
  if (!EMPLOYMENT_NEXT[employment.status].includes(status)) throw new ApiFailure("conflict");
  if (endDate !== null && endDate < employment.startDate) {
    return apiError(422, "invalid_request", [{ path: "endDate", message: INVALID_FIELD }]);
  }

  const nextEndDate = status === "left" ? endDate : employment.endDate;
  const probationEndsOn =
    employment.probationEndsOn !== null &&
    nextEndDate !== null &&
    nextEndDate < employment.probationEndsOn
      ? nextEndDate
      : employment.probationEndsOn;
  const next = StaffEmploymentSchema.parse({
    ...employment,
    status,
    leftReason,
    endDate: nextEndDate,
    probationEndsOn,
    updatedAt: ctx.now.toISOString(),
  });
  const saved = saveRow(mockDb.staffEmployments, employment, next, key);
  refreshFilled(next.positionId);
  if (status === "left" && endDate !== null) endProfile(profile, endDate);
  return saved;
}

function publishJobPost(ctx: WriteContext, jobPostId: unknown): Response {
  const post = found(
    ofTenant(mockDb.jobPosts, ctx.viewer.tenantId).find((row) => row.id === jobPostId),
  );
  const key = ctx.key();
  const cached = replaysFor(mockDb.jobPosts).get(key);
  if (cached !== undefined) return HttpResponse.json(cached);
  if (post.status !== "draft") throw new ApiFailure("conflict");

  const at = ctx.now.toISOString();
  const next = JobPostSchema.parse({
    ...post,
    status: "published",
    publishedAt: at,
    updatedAt: at,
  });
  return saveRow(mockDb.jobPosts, post, next, key);
}

function closeJobPost(ctx: WriteContext, jobPostId: unknown): Response {
  const post = found(
    ofTenant(mockDb.jobPosts, ctx.viewer.tenantId).find((row) => row.id === jobPostId),
  );
  const key = ctx.key();
  const cached = replaysFor(mockDb.jobPosts).get(key);
  if (cached !== undefined) return HttpResponse.json(cached);
  if (post.status !== "published") throw new ApiFailure("conflict");

  const next = JobPostSchema.parse({
    ...post,
    status: "closed",
    updatedAt: ctx.now.toISOString(),
  });
  return saveRow(mockDb.jobPosts, post, next, key);
}

function recordInterviewOutcome(ctx: WriteContext, interviewId: unknown): Response {
  const interview = found(
    ofTenant(mockDb.interviews, ctx.viewer.tenantId).find((row) => row.id === interviewId),
  );
  const key = ctx.key();
  const cached = replaysFor(mockDb.interviews).get(key);
  if (cached !== undefined) return HttpResponse.json(cached);

  const parsed = InterviewOutcomeInputSchema.safeParse(ctx.raw);
  if (!parsed.success) return invalidBody(parsed.error);
  if (interview.status !== "scheduled") throw new ApiFailure("conflict");

  const { status, scores, recommendation } = parsed.data;
  if (scores.some((score) => !interview.panelStaffProfileIds.includes(score.staffProfileId))) {
    return apiError(422, "invalid_request", [{ path: "scores", message: INVALID_FIELD }]);
  }

  const next = InterviewSchema.parse({
    ...interview,
    status,
    scores,
    recommendation,
    updatedAt: ctx.now.toISOString(),
  });
  return saveRow(mockDb.interviews, interview, next, key);
}

export const m47StaffWriteHandlers = [
  http.post(`*${API_BASE}/onboarding-tasks/:id/done`, ({ request, params }) =>
    writeM47(request, STAFF_MANAGE, (ctx) => completeOnboardingTask(ctx, params["id"])),
  ),
  http.post(`*${API_BASE}/positions/:id/status`, ({ request, params }) =>
    writeM47(request, STAFF_MANAGE, (ctx) => setPositionStatus(ctx, params["id"])),
  ),
  http.post(`*${API_BASE}/staff-employments/:id/status`, ({ request, params }) =>
    writeM47(request, STAFF_MANAGE, (ctx) => setEmploymentStatus(ctx, params["id"])),
  ),
  http.post(`*${API_BASE}/job-posts/:id/publish`, ({ request, params }) =>
    writeM47(request, RECRUITMENT_MANAGE, (ctx) => publishJobPost(ctx, params["id"])),
  ),
  http.post(`*${API_BASE}/job-posts/:id/close`, ({ request, params }) =>
    writeM47(request, RECRUITMENT_MANAGE, (ctx) => closeJobPost(ctx, params["id"])),
  ),
  http.post(`*${API_BASE}/interviews/:id/outcome`, ({ request, params }) =>
    writeM47(request, RECRUITMENT_MANAGE, (ctx) => recordInterviewOutcome(ctx, params["id"])),
  ),
];
