import {
  LiveJoinSchema,
  LiveRecordingSchema,
  LiveSessionInputSchema,
  LiveSessionSchema,
  LiveSummarySchema,
  pageSchema,
  type LiveSession,
  type LiveSummary,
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
import { learningSpaceAccess } from "./learningSpaces";
import { applyScenario, readScenario } from "../scenarios";
import { API_BASE, found, get, list, ok, param } from "./route";

const M = { module: "M36", permission: "m36.live.read" } as const;
const HOST = "m36.live.host";
const COURSE_MANAGE = "m30.course.manage";

function liveAccess(viewer: Viewer) {
  const { tenantId, personId } = viewer;
  const { spaces, spaceById, wide, manages } = learningSpaceAccess(viewer, HOST);
  const courses = learningSpaceAccess(viewer, COURSE_MANAGE);
  const isAdmin = wide && courses.wide;
  const spaceIds = new Set(spaces.map((space) => space.id));
  const ownProfiles = ofTenant(mockDb.roleProfiles, tenantId).filter(
    (row) => row.personId === personId,
  );
  const ownProfileIds = new Set(ownProfiles.map((row) => row.id));
  const staffIds = new Set(ownProfiles.filter((r) => r.kind === "staff").map((r) => r.id));
  // A listed host sees the class they lead, also of a course they do not teach.
  const sessions = ofTenant(mockDb.liveSessions, tenantId).filter((row) =>
    row.courseSpaceId === null
      ? isAdmin
      : spaceIds.has(row.courseSpaceId) || row.hostStaffProfileIds.some((id) => staffIds.has(id)),
  );

  function sessionAccess(id: string | undefined) {
    const session = found(sessions.find((row) => row.id === id));
    const space =
      session.courseSpaceId === null
        ? null
        : found(
            ofTenant(mockDb.courseSpaces, tenantId).find((row) => row.id === session.courseSpaceId),
          );
    const leads = manages(space) && courses.manages(space);
    const isStaff = (profileId: string) =>
      leads ||
      space?.staffProfileIds.includes(profileId) === true ||
      session.hostStaffProfileIds.includes(profileId);
    const staff = leads || [...staffIds].some(isStaff);
    return { session, staff, ownProfileIds, isStaff };
  }

  return { sessions, spaceById, sessionAccess };
}

const invalidField = (path: string) => ({ path, message: "Invalid live class field" });

function activeStaff(tenantId: string, now: string) {
  // "Today" is the institution's date, not the UTC date (D103).
  const today = tenantDate(tenantId, now);
  return ofTenant(mockDb.roleProfiles, tenantId).filter(
    (row) =>
      row.kind === "staff" &&
      row.status === "active" &&
      row.effectiveFrom <= today &&
      (row.effectiveTo === null || row.effectiveTo >= today),
  );
}

async function liveWrite(
  request: Request,
  write: (viewer: Viewer, key: string) => Response | Promise<Response>,
) {
  const early = await applyScenario(readScenario(request));
  if (early) return early;

  try {
    const viewer = readViewer(request);
    if (!entitled(viewer.tenantId, M.module)) throw new ApiFailure("module_disabled");
    if (!viewer.permissions.has(HOST)) throw new ApiFailure("forbidden");
    const key = request.headers.get("Idempotency-Key");
    if (!key) throw new ApiFailure("invalid_request");
    return await write(viewer, key);
  } catch (error) {
    if (error instanceof ApiFailure) return failureResponse(error);
    throw error;
  }
}

// Receipts share the lifetime of the mock rows they belong to.
const scheduleReceipts = new WeakMap<
  (typeof mockDb.roleProfiles)[number],
  Map<string, LiveSession>
>();
const publishReceipts = new WeakMap<
  LiveSession,
  { key: string; staffId: string; data: LiveSummary }
>();

function checkSchedulingSpace(
  viewer: Viewer,
  courseSpaceId: string | null,
  ownStaffIds: readonly string[],
) {
  const space =
    courseSpaceId === null ? null : learningSpaceAccess(viewer, HOST).spaceById(courseSpaceId);
  if (
    !learningSpaceAccess(viewer, COURSE_MANAGE).manages(space) &&
    !ownStaffIds.some((id) => space?.staffProfileIds.includes(id))
  ) {
    throw new ApiFailure("forbidden");
  }
}

async function scheduleLiveSession(request: Request, viewer: Viewer, key: string) {
  const raw: unknown = await request.json().catch(() => undefined);
  const now = new Date().toISOString();
  const { tenantId, personId } = viewer;
  const staff = activeStaff(tenantId, now);
  const own = staff.filter((row) => row.personId === personId);
  const caller = own[0];
  if (!caller) throw new ApiFailure("forbidden");

  const receipts = scheduleReceipts.get(caller) ?? new Map<string, LiveSession>();
  const replay = receipts.get(key);
  const ownStaffIds = own.map((row) => row.id);
  if (replay) {
    checkSchedulingSpace(viewer, replay.courseSpaceId, ownStaffIds);
    return ok(LiveSessionSchema, replay);
  }

  const input = LiveSessionInputSchema.safeParse(raw);
  if (!input.success) {
    return apiError(
      422,
      "invalid_request",
      input.error.issues.map((issue) => invalidField(issue.path.join(".") || "body")),
    );
  }

  const { courseSpaceId, scheduledStart, hostStaffProfileIds } = input.data;
  checkSchedulingSpace(viewer, courseSpaceId, ownStaffIds);
  if (Date.parse(scheduledStart) < Date.parse(now)) {
    return apiError(422, "invalid_request", [invalidField("scheduledStart")]);
  }

  const activeIds = new Set(staff.map((row) => row.id));
  const invalidHosts = hostStaffProfileIds.flatMap((id, index) =>
    activeIds.has(id) ? [] : [invalidField(`hostStaffProfileIds.${index}`)],
  );
  if (invalidHosts.length > 0) return apiError(422, "invalid_request", invalidHosts);

  const session = LiveSessionSchema.parse({
    ...input.data,
    id: globalThis.crypto.randomUUID(),
    tenantId,
    provider: "demo",
    externalMeetingId: null,
    timetableSlotId: null,
    status: "scheduled",
    actualStart: null,
    actualEnd: null,
    createdAt: now,
    updatedAt: now,
  });
  mockDb.liveSessions.push(session);
  receipts.set(key, session);
  scheduleReceipts.set(caller, receipts);
  return HttpResponse.json(session, { status: 201 });
}

async function publishLiveSummary(
  request: Request,
  viewer: Viewer,
  key: string,
  id: string | undefined,
) {
  const body = await request.text().catch(() => null);
  const { tenantId, personId } = viewer;
  const { session, isStaff } = liveAccess(viewer).sessionAccess(id);
  const now = new Date().toISOString();
  const publisher = activeStaff(tenantId, now).find(
    (row) => row.personId === personId && isStaff(row.id),
  );
  if (!publisher) throw new ApiFailure("forbidden");

  const summary = found(
    ofTenant(mockDb.liveSummaries, tenantId).find((row) => row.sessionId === session.id),
  );
  if (body !== "") return apiError(422, "invalid_request", [invalidField("body")]);

  const ai = mockDb.aiSettings.find((row) => row.tenantId === tenantId);
  if (!ai?.enabled || ai.modules["M36"] !== true || ai.blockedModules.includes("M36")) {
    throw new ApiFailure("conflict");
  }

  const replay = publishReceipts.get(session);
  if (replay?.key === key && replay.staffId === publisher.id) {
    return ok(LiveSummarySchema, replay.data);
  }
  if (summary.status !== "draft") throw new ApiFailure("conflict");

  const published: LiveSummary = {
    ...summary,
    status: "published",
    publishedByStaffProfileId: publisher.id,
    publishedAt: now,
  };
  const response = ok(LiveSummarySchema, published);
  mockDb.liveSummaries[mockDb.liveSummaries.indexOf(summary)] = published;
  publishReceipts.set(session, { key, staffId: publisher.id, data: published });
  return response;
}

export const m36Handlers = [
  http.post(`*${API_BASE}/live-sessions`, ({ request }) =>
    liveWrite(request, (viewer, key) => scheduleLiveSession(request, viewer, key)),
  ),
  http.post(`*${API_BASE}/live-sessions/:id/summary/publish`, ({ request, params }) => {
    const id = params["id"];
    return liveWrite(request, (viewer, key) =>
      publishLiveSummary(request, viewer, key, typeof id === "string" ? id : undefined),
    );
  }),
  get("/live-sessions", M, (ctx) => {
    const { sessions, spaceById } = liveAccess(ctx.viewer);
    const courseSpaceId = param(ctx.url, "courseSpaceId");
    if (courseSpaceId !== null) spaceById(courseSpaceId);
    const rows = sessions.filter(
      (row) => courseSpaceId === null || row.courseSpaceId === courseSpaceId,
    );
    return list(ctx, rows, pageSchema(LiveSessionSchema));
  }),
  get("/live-sessions/:id", M, (ctx) =>
    ok(LiveSessionSchema, liveAccess(ctx.viewer).sessionAccess(ctx.params["id"]).session),
  ),
  get("/live-sessions/:id/joins", M, (ctx) => {
    const { session, staff, ownProfileIds } = liveAccess(ctx.viewer).sessionAccess(
      ctx.params["id"],
    );
    const rows = ofTenant(mockDb.liveJoins, ctx.viewer.tenantId).filter(
      (row) => row.sessionId === session.id && (staff || ownProfileIds.has(row.profileId)),
    );
    return list(ctx, rows, pageSchema(LiveJoinSchema));
  }),
  get("/live-sessions/:id/recordings", M, (ctx) => {
    const { session, staff } = liveAccess(ctx.viewer).sessionAccess(ctx.params["id"]);
    const rows = ofTenant(mockDb.liveRecordings, ctx.viewer.tenantId).filter(
      (row) =>
        row.sessionId === session.id &&
        (staff || (row.visibleToLearners && row.status === "ready")),
    );
    return list(ctx, rows, pageSchema(LiveRecordingSchema));
  }),
  get("/live-sessions/:id/summary", M, (ctx) => {
    const { session, staff } = liveAccess(ctx.viewer).sessionAccess(ctx.params["id"]);
    const summary = found(
      ofTenant(mockDb.liveSummaries, ctx.viewer.tenantId).find(
        (row) => row.sessionId === session.id && (staff || row.status === "published"),
      ),
    );
    return ok(LiveSummarySchema, summary);
  }),
];
