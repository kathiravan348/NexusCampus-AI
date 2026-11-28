import {
  AiMarkingSuggestionSchema,
  AssignmentSchema,
  AssignmentSubmissionSchema,
  OriginalitySignalSchema,
  PeerReviewSchema,
  SubmissionFeedbackSchema,
  pageSchema,
  type AssignmentSubmission,
  type CourseSpace,
} from "@nexus/contracts";
import { http } from "msw";
import { z } from "zod";
import {
  ApiFailure,
  entitled,
  failureResponse,
  ofTenant,
  readViewer,
  type Viewer,
} from "../context";
import { mockDb } from "../db";
import { applyScenario, readScenario } from "../scenarios";
import { API_BASE, found, get, list, ok, param } from "./route";

const M = { module: "M32", permission: "m32.assignment.read" } as const;
const MARK = "m32.submission.mark";

/** Match the M30 course membership rules for teaching and learning records. */
export function learningSpaceAccess(viewer: Viewer, managePermission: string) {
  const { tenantId, personId, permissions } = viewer;
  const manage = permissions.has(managePermission);
  const staffIds = new Set(
    ofTenant(mockDb.roleProfiles, tenantId)
      .filter((row) => row.kind === "staff" && row.personId === personId)
      .map((row) => row.id),
  );
  const learnerIds = new Set(
    ofTenant(mockDb.learners, tenantId)
      .filter((row) => row.personId === personId)
      .map((row) => row.id),
  );
  const enrolments = ofTenant(mockDb.enrolments, tenantId).filter((row) =>
    learnerIds.has(row.learnerId),
  );
  const teaches = (space: CourseSpace) => space.staffProfileIds.some((id) => staffIds.has(id));
  const spaces = ofTenant(mockDb.courseSpaces, tenantId).filter(
    (space) =>
      manage ||
      (space.status === "published" &&
        (teaches(space) ||
          enrolments.some(
            (row) =>
              row.classGroupId !== null &&
              space.classGroupIds.includes(row.classGroupId) &&
              (space.academicYearId === null || row.academicYearId === space.academicYearId),
          ))),
  );
  const spaceById = (id: string | null) => found(spaces.find((space) => space.id === id));
  const readClassRows = (space: CourseSpace | null) =>
    (manage && learnerIds.size === 0) || (space !== null && teaches(space));
  return { spaces, spaceById, readClassRows, learnerIds, manage };
}

function assignmentAccess(viewer: Viewer) {
  const { tenantId } = viewer;
  const { manage, spaces, spaceById, readClassRows, learnerIds } = learningSpaceAccess(
    viewer,
    "m32.assignment.manage",
  );
  const spaceIds = new Set(spaces.map((space) => space.id));
  const assignments = ofTenant(mockDb.assignments, tenantId).filter(
    (row) =>
      spaceIds.has(row.courseSpaceId) && (manage || ["published", "closed"].includes(row.status)),
  );
  const assignmentById = (id: string | undefined) =>
    found(assignments.find((row) => row.id === id));
  const isAuthor = (row: AssignmentSubmission) =>
    learnerIds.has(row.learnerId) || row.groupLearnerIds.some((id) => learnerIds.has(id));
  const canReadClass = (courseSpaceId: string) => readClassRows(spaceById(courseSpaceId));

  function submissionAccess(id: string | undefined) {
    const submission = found(
      ofTenant(mockDb.assignmentSubmissions, tenantId).find((row) => row.id === id),
    );
    const assignment = assignmentById(submission.assignmentId);
    const staff = canReadClass(assignment.courseSpaceId);
    const author = isAuthor(submission);
    if (!staff && !author) throw new ApiFailure("not_found");
    return { submission, staff, author };
  }

  return {
    assignments,
    assignmentById,
    spaceById,
    learnerIds,
    isAuthor,
    canReadClass,
    submissionAccess,
  };
}

const SubmissionInput = z.strictObject({
  clientId: z.uuid(),
  text: z.string().max(20000).nullable(),
  linkUrl: z.url({ protocol: /^https$/ }).nullable(),
  submit: z.boolean(),
});

// Keep replay receipts scoped to the stored row. Resetting the mock database drops the receipts.
const receipts = new WeakMap<AssignmentSubmission, Set<string>>();

async function saveSubmission(request: Request, assignmentId: unknown) {
  const early = await applyScenario(readScenario(request));
  if (early) return early;
  try {
    const viewer = readViewer(request);
    const { tenantId, personId, permissions } = viewer;
    if (!entitled(tenantId, M.module)) throw new ApiFailure("module_disabled");
    if (!permissions.has(M.permission)) throw new ApiFailure("forbidden");
    if (
      ofTenant(mockDb.roleProfiles, tenantId).some(
        (p) => p.personId === personId && p.kind === "staff",
      )
    )
      throw new ApiFailure("not_found");
    const assignment = found(
      ofTenant(mockDb.assignments, tenantId).find((a) => a.id === assignmentId),
    );
    const space = found(
      ofTenant(mockDb.courseSpaces, tenantId).find(
        (s) => s.id === assignment.courseSpaceId && s.status === "published",
      ),
    );
    const learners = ofTenant(mockDb.learners, tenantId).filter((l) => l.personId === personId);
    const enrolment = found(
      ofTenant(mockDb.enrolments, tenantId).find(
        (e) =>
          e.status === "active" &&
          learners.some((l) => l.id === e.learnerId) &&
          e.classGroupId !== null &&
          space.classGroupIds.includes(e.classGroupId) &&
          (space.academicYearId === null || e.academicYearId === space.academicYearId),
      ),
    );
    const parsed = SubmissionInput.safeParse(await request.json().catch(() => undefined));
    if (!parsed.success) throw new ApiFailure("invalid_request");
    const { clientId, text, linkUrl, submit } = parsed.data;
    const own = ofTenant(mockDb.assignmentSubmissions, tenantId).filter(
      (s) => s.assignmentId === assignment.id && s.learnerId === enrolment.learnerId,
    );
    const key = `${clientId}:${submit}`;
    const replay = own.find(
      (s) =>
        receipts.get(s)?.has(key) || (s.clientId === clientId && (s.status !== "draft" || !submit)),
    );
    if (replay) return ok(AssignmentSubmissionSchema, replay);
    const now = new Date();
    if (
      assignment.status !== "published" ||
      now.getTime() < Date.parse(assignment.openAt) ||
      (assignment.lateUntil !== null && now.getTime() > Date.parse(assignment.lateUntil))
    )
      throw new ApiFailure("conflict");
    if (
      (text !== null && !assignment.submissionKinds.includes("text")) ||
      (linkUrl !== null && !assignment.submissionKinds.includes("link")) ||
      (submit && !text?.trim() && !linkUrl)
    )
      throw new ApiFailure("invalid_request");
    const latest = own.sort((a, b) => b.attempt - a.attempt)[0];
    if (latest?.status === "submitted" || latest?.status === "late")
      throw new ApiFailure("conflict");
    const draft = latest?.status === "draft" ? latest : undefined;
    const at = now.toISOString();
    const row = AssignmentSubmissionSchema.safeParse({
      id: draft?.id ?? `sub-${crypto.randomUUID()}`,
      tenantId,
      assignmentId: assignment.id,
      learnerId: enrolment.learnerId,
      groupLearnerIds: draft?.groupLearnerIds ?? [],
      attempt: draft?.attempt ?? (latest?.attempt ?? 0) + 1,
      clientId,
      text,
      linkUrl,
      files: draft?.files ?? [],
      deviceId: draft?.deviceId ?? null,
      status: submit
        ? now.getTime() > Date.parse(assignment.dueAt)
          ? "late"
          : "submitted"
        : "draft",
      submittedAt: submit ? at : null,
      createdAt: draft?.createdAt ?? at,
      updatedAt: at,
    });
    if (!row.success) throw new ApiFailure("invalid_request");
    const keys = draft && receipts.get(draft);
    receipts.set(row.data, (keys ?? new Set<string>()).add(key));
    if (draft) mockDb.assignmentSubmissions[mockDb.assignmentSubmissions.indexOf(draft)] = row.data;
    else mockDb.assignmentSubmissions.push(row.data);
    return ok(AssignmentSubmissionSchema, row.data);
  } catch (error) {
    if (error instanceof ApiFailure) return failureResponse(error);
    throw error;
  }
}

export const m32Handlers = [
  http.post(`*${API_BASE}/assignments/:id/submissions`, ({ request, params }) =>
    saveSubmission(request, params["id"]),
  ),
  get("/assignments", M, (ctx) => {
    const { assignments, spaceById } = assignmentAccess(ctx.viewer);
    const courseSpaceId = param(ctx.url, "courseSpaceId");
    if (courseSpaceId !== null) spaceById(courseSpaceId);
    const rows = assignments.filter(
      (row) => courseSpaceId === null || row.courseSpaceId === courseSpaceId,
    );
    return list(ctx, rows, pageSchema(AssignmentSchema));
  }),
  get("/assignments/:id", M, (ctx) =>
    ok(AssignmentSchema, assignmentAccess(ctx.viewer).assignmentById(ctx.params["id"])),
  ),
  get("/assignments/:id/submissions", M, (ctx) => {
    const { assignmentById, canReadClass, learnerIds, isAuthor } = assignmentAccess(ctx.viewer);
    const ownOnly = param(ctx.url, "author") === "self";
    const assignment = assignmentById(ctx.params["id"]);
    const staff = canReadClass(assignment.courseSpaceId);
    const rows = ofTenant(mockDb.assignmentSubmissions, ctx.viewer.tenantId).filter(
      (row) =>
        row.assignmentId === assignment.id &&
        (staff || isAuthor(row)) &&
        (!ownOnly || learnerIds.has(row.learnerId)),
    );
    return list(ctx, rows, pageSchema(AssignmentSubmissionSchema));
  }),
  get("/submissions/:id/feedback", M, (ctx) => {
    const { submission, staff } = assignmentAccess(ctx.viewer).submissionAccess(ctx.params["id"]);
    const rows = ofTenant(mockDb.submissionFeedback, ctx.viewer.tenantId).filter(
      (row) => row.submissionId === submission.id && (staff || row.releasedAt !== null),
    );
    return list(ctx, rows, pageSchema(SubmissionFeedbackSchema));
  }),
  get("/submissions/:id/peer-reviews", M, (ctx) => {
    const { submission, author } = assignmentAccess(ctx.viewer).submissionAccess(ctx.params["id"]);
    const rows = ofTenant(mockDb.peerReviews, ctx.viewer.tenantId)
      .filter(
        (row) => row.submissionId === submission.id && row.assignmentId === submission.assignmentId,
      )
      .map((row) => (author && row.anonymous ? { ...row, reviewerLearnerId: null } : row));
    return list(ctx, rows, pageSchema(PeerReviewSchema));
  }),
  get("/submissions/:id/originality", M, (ctx) => {
    if (!ctx.viewer.permissions.has(MARK)) throw new ApiFailure("forbidden");
    const { submission } = assignmentAccess(ctx.viewer).submissionAccess(ctx.params["id"]);
    const rows = ofTenant(mockDb.originalitySignals, ctx.viewer.tenantId).filter(
      (row) => row.submissionId === submission.id,
    );
    return list(ctx, rows, pageSchema(OriginalitySignalSchema));
  }),
  get("/submissions/:id/ai-suggestions", M, (ctx) => {
    if (!ctx.viewer.permissions.has(MARK)) throw new ApiFailure("forbidden");
    const { submission } = assignmentAccess(ctx.viewer).submissionAccess(ctx.params["id"]);
    const rows = ofTenant(mockDb.aiMarkingSuggestions, ctx.viewer.tenantId).filter(
      (row) => row.submissionId === submission.id,
    );
    return list(ctx, rows, pageSchema(AiMarkingSuggestionSchema));
  }),
];
