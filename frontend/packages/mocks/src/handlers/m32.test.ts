import {
  AiMarkingSuggestionSchema,
  AssignmentSchema,
  AssignmentSubmissionSchema,
  OriginalitySignalSchema,
  PeerReviewSchema,
  SubmissionFeedbackSchema,
  pageSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { ZodType } from "zod";
import { MOCK_HEADER, permissionsOf } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, USER } from "../fixtures";
import { roleId } from "../fixtures/ids";
import { server } from "../node";
import type { Parser } from "./route";

const tenant = TENANT.riverside;

function api(
  path: string,
  userId: string = USER.rvHelen,
  tenantId: string = tenant,
  init?: RequestInit,
) {
  return fetch(`http://localhost/api/v1${path}`, {
    ...init,
    headers: { [MOCK_HEADER.tenant]: tenantId, [MOCK_HEADER.user]: userId },
  });
}

function signInAs(personId: string, role: "learner" | "teacher") {
  const user = mockDb.users.find((row) => row.id === USER.rvHelen)!;
  user.personId = personId;
  const assignment = mockDb.roleAssignments.find((row) => row.userId === user.id)!;
  mockDb.roleAssignments = mockDb.roleAssignments.filter((row) => row.userId !== user.id);
  mockDb.roleAssignments.push({ ...assignment, roleId: roleId(tenant, role) });
}

function essay() {
  const review = mockDb.peerReviews.find((row) => row.tenantId === tenant && row.anonymous)!;
  const submission = mockDb.assignmentSubmissions.find((row) => row.id === review.submissionId)!;
  const assignment = mockDb.assignments.find((row) => row.id === submission.assignmentId)!;
  return {
    assignment,
    submission,
    review,
    assignmentPath: `/assignments/${assignment.id}`,
    submissionPath: `/submissions/${submission.id}`,
  };
}

async function parse<T>(response: Response, schema: Parser<T>): Promise<T> {
  expect(response.status).toBe(200);
  return schema.parse(await response.json());
}

async function readPage<T>(path: string, schema: ZodType<T>) {
  return parse(await api(path), pageSchema(schema));
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M32 read handlers", () => {
  it("serves all assignment endpoints to an admin", async () => {
    const { assignment, submission, review, assignmentPath, submissionPath } = essay();
    const assignments = await readPage(
      `/assignments?courseSpaceId=${assignment.courseSpaceId}`,
      AssignmentSchema,
    );
    expect(assignments.items).toEqual([assignment]);
    expect(await parse(await api(assignmentPath), AssignmentSchema)).toEqual(assignment);
    const submissions = await readPage(`${assignmentPath}/submissions`, AssignmentSubmissionSchema);
    expect(submissions.total).toBe(2);
    const feedback = await readPage(`${submissionPath}/feedback`, SubmissionFeedbackSchema);
    expect(feedback.items[0]?.submissionId).toBe(submission.id);
    const reviews = await readPage(`${submissionPath}/peer-reviews`, PeerReviewSchema);
    expect(reviews.items).toEqual([review]);
    const suggestions = await readPage(
      `${submissionPath}/ai-suggestions`,
      AiMarkingSuggestionSchema,
    );
    expect(suggestions.items[0]?.aiGenerated).toBe(true);

    const originality = mockDb.originalitySignals[0]!;
    const admin = mockDb.users.find(
      (row) =>
        row.tenantId === originality.tenantId &&
        permissionsOf(row.id).has("m32.assignment.manage") &&
        permissionsOf(row.id).has("m32.submission.mark"),
    )!;
    const signals = await parse(
      await api(`/submissions/${originality.submissionId}/originality`, admin.id, admin.tenantId),
      pageSchema(OriginalitySignalSchema),
    );
    expect(signals.items).toContainEqual(originality);
  });

  it("limits learners to visible assignments, own submissions and released feedback", async () => {
    const { assignment, submission, review, assignmentPath, submissionPath } = essay();
    const learner = mockDb.learners.find((row) => row.id === submission.learnerId)!;
    signInAs(learner.personId, "learner");
    const other = mockDb.assignmentSubmissions.find(
      (row) => row.assignmentId === assignment.id && row.id !== submission.id,
    )!;
    const released = mockDb.submissionFeedback.find((row) => row.submissionId === submission.id)!;
    mockDb.submissionFeedback.push({ ...released, id: "feedback-unreleased", releasedAt: null });
    mockDb.assignments.push({ ...assignment, id: "assignment-draft", status: "draft" });

    const assignments = await parse(await api("/assignments"), pageSchema(AssignmentSchema));
    expect(assignments.items).toContainEqual(assignment);
    expect(assignments.items.every((row) => ["published", "closed"].includes(row.status))).toBe(
      true,
    );
    expect((await api("/assignments/assignment-draft")).status).toBe(404);
    const submissions = await readPage(`${assignmentPath}/submissions`, AssignmentSubmissionSchema);
    expect(submissions.items).toEqual([submission]);
    const feedback = await readPage(`${submissionPath}/feedback`, SubmissionFeedbackSchema);
    expect(feedback.items).toEqual([released]);
    const reviews = await readPage(`${submissionPath}/peer-reviews`, PeerReviewSchema);
    expect(reviews.items).toEqual([{ ...review, reviewerLearnerId: null }]);
    expect((await api(`/submissions/${other.id}/feedback`)).status).toBe(404);
    expect((await api(`/submissions/${other.id}/peer-reviews`)).status).toBe(404);
    expect((await api(`${submissionPath}/originality`)).status).toBe(403);
    expect((await api(`${submissionPath}/ai-suggestions`)).status).toBe(403);

    const groupReview = mockDb.peerReviews.find((row) => row.submissionId === other.id)!;
    const reviewer = mockDb.learners.find(
      (row) => row.tenantId === tenant && row.id !== learner.id && row.id !== other.learnerId,
    )!;
    groupReview.reviewerLearnerId = reviewer.id;
    other.groupLearnerIds = [learner.id];
    const groupSubmissions = await readPage(
      `${assignmentPath}/submissions`,
      AssignmentSubmissionSchema,
    );
    expect(groupSubmissions.items).toEqual([submission, other]);
    const groupReviews = await readPage(`/submissions/${other.id}/peer-reviews`, PeerReviewSchema);
    expect(groupReviews.items).toEqual([
      expect.objectContaining({ submissionId: other.id, reviewerLearnerId: null }),
    ]);
  });

  it("lets a teacher of the space see all its submissions and reviewer identities", async () => {
    const { assignment, review, assignmentPath, submissionPath } = essay();
    const staff = mockDb.roleProfiles.find((row) => row.id === assignment.createdByStaffProfileId)!;
    signInAs(staff.personId, "teacher");
    const teacherRole = mockDb.roles.find((row) => row.id === roleId(tenant, "teacher"))!;
    teacherRole.permissions = teacherRole.permissions.filter(
      (code) => code !== "m32.assignment.manage",
    );
    const submissions = await readPage(`${assignmentPath}/submissions`, AssignmentSubmissionSchema);
    expect(submissions.items).toEqual(
      mockDb.assignmentSubmissions.filter((row) => row.assignmentId === assignment.id),
    );
    const reviews = await readPage(`${submissionPath}/peer-reviews`, PeerReviewSchema);
    expect(reviews.items).toEqual([review]);
  });

  it("returns 404 for foreign course, assignment and submission IDs", async () => {
    const { assignment, assignmentPath, submissionPath } = essay();
    for (const path of [
      `/assignments?courseSpaceId=${assignment.courseSpaceId}`,
      assignmentPath,
      `${assignmentPath}/submissions`,
      `${submissionPath}/feedback`,
      `${submissionPath}/peer-reviews`,
      `${submissionPath}/originality`,
      `${submissionPath}/ai-suggestions`,
    ]) {
      expect((await api(path, USER.lsPriya, TENANT.littleSteps)).status).toBe(404);
    }
  });

  it("requires assignment read permission and module entitlement", async () => {
    mockDb.roleAssignments = mockDb.roleAssignments.filter((row) => row.userId !== USER.rvHelen);
    const forbidden = await api("/assignments");
    expect(forbidden.status).toBe(403);
    expect(await forbidden.json()).toMatchObject({ error: { code: "forbidden" } });

    resetMockDb();
    mockDb.entitlements = mockDb.entitlements.filter(
      (row) => row.tenantId !== tenant || row.moduleId !== "M32",
    );
    const disabled = await api("/assignments");
    expect(disabled.status).toBe(403);
    expect(await disabled.json()).toMatchObject({ error: { code: "module_disabled" } });
  });
});

function openWork() {
  const { assignment, submission } = essay();
  const learner = mockDb.learners.find((row) => row.id === submission.learnerId)!;
  signInAs(learner.personId, "learner");
  const now = Date.now();
  Object.assign(assignment, {
    status: "published",
    submissionKinds: ["text", "link"],
    openAt: new Date(now - 86400000).toISOString(),
    dueAt: new Date(now + 86400000).toISOString(),
    lateUntil: new Date(now + 172800000).toISOString(),
  });
  mockDb.assignmentSubmissions = mockDb.assignmentSubmissions.filter(
    (s) => s.assignmentId !== assignment.id,
  );
  return { assignment, learner };
}

const draftInput = { text: "Private", linkUrl: null, submit: false };
const answer = () => ({ ...draftInput, clientId: crypto.randomUUID() });

function post(id: string, body: unknown) {
  return api(`/assignments/${id}/submissions`, USER.rvHelen, tenant, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

describe("M32 learner writes", () => {
  it("updates the same draft, submits it once and preserves the result across retries", async () => {
    const { assignment } = openWork();
    const draft = answer();
    const first = await parse(await post(assignment.id, draft), AssignmentSubmissionSchema);
    const edited = { ...answer(), text: "Second answer" };
    const result = async (body: unknown) =>
      parse(await post(assignment.id, body), AssignmentSubmissionSchema);
    const saved = await result(edited);
    expect(saved).toMatchObject({ id: first.id, attempt: 1, status: "draft", text: edited.text });
    const send = { ...answer(), text: null, linkUrl: "https://example.org/work", submit: true };
    const submitted = await result(send);
    expect(submitted).toMatchObject({ id: first.id, status: "submitted", linkUrl: send.linkUrl });
    expect(submitted.submittedAt).not.toBeNull();
    assignment.status = "closed";
    for (const body of [send, draft]) {
      expect(await result(body)).toEqual(submitted);
    }
    expect(
      mockDb.assignmentSubmissions.filter((s) => s.assignmentId === assignment.id),
    ).toHaveLength(1);
  });

  it("marks late work, rejects writes outside the window and conceals answers in errors", async () => {
    const { assignment } = openWork();
    const body = { ...answer(), submit: true };
    assignment.dueAt = new Date(Date.now() - 2000).toISOString();
    for (const change of [
      { lateUntil: new Date(Date.now() - 1000).toISOString() },
      { status: "closed" },
      { status: "draft" },
    ]) {
      Object.assign(assignment, { lateUntil: null }, change);
      const response = await post(assignment.id, body);
      expect(response.status).toBe(409);
      expect(await response.text()).not.toContain(body.text);
    }
    assignment.status = "published";
    const late = await parse(await post(assignment.id, body), AssignmentSubmissionSchema);
    expect(late.status).toBe("late");
  });

  it("rejects empty submissions, unapproved kinds, unsafe URLs and extra fields", async () => {
    const { assignment } = openWork();
    assignment.submissionKinds = ["text"];
    const body = { ...answer(), submit: true };
    for (const invalid of [
      { ...body, text: "  " },
      { ...body, linkUrl: "https://example.org" },
      { ...body, linkUrl: "http://example.org" },
      { ...body, learnerId: "other" },
    ]) {
      const response = await post(assignment.id, invalid);
      expect(response.status).toBe(400);
      const error: unknown = await response.json();
      expect(error).toMatchObject({ error: { code: "invalid_request" } });
      expect(JSON.stringify(error)).not.toContain(body.text);
    }
  });

  it("conceals foreign assignments and rejects unenrolled learners and staff", async () => {
    const { assignment, learner } = openWork();
    const foreign = mockDb.assignments.find((a) => a.tenantId !== tenant)!;
    const body = answer();
    mockDb.enrolments = mockDb.enrolments.filter((e) => e.learnerId !== learner.id);
    const staff = mockDb.roleProfiles.find((p) => p.id === assignment.createdByStaffProfileId)!;
    for (const id of [foreign.id, assignment.id]) {
      const denied = await post(id, body);
      expect(denied.status).toBe(404);
      expect(await denied.text()).not.toContain(body.text);
    }
    signInAs(staff.personId, "teacher");
    expect((await post(assignment.id, body)).status).toBe(404);
  });
});
