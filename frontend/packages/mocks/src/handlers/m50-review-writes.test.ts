import { AppraisalAiSuggestionSchema, AppraisalReviewSchema } from "@nexus/contracts";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb } from "../db";
import { APPRAISAL_IDS, TENANT, USER, resetMockDb } from "../index";
import { m50ReviewWriteHandlers } from "./m50-review-writes";
import { API_BASE } from "./route";

const server = setupServer(...m50ReviewWriteHandlers);
beforeAll(() => server.listen());
afterEach(() => resetMockDb());
afterAll(() => server.close());

const tenant = TENANT.riverside;
const { review: reviewId, cycle: cycleId } = APPRAISAL_IDS[tenant];
const tom = USER.rvTom;
const helen = USER.rvHelen;
const reviewPath = `/appraisal-reviews/${reviewId}`;

function post(path: string, userId: string, body?: unknown, key?: string) {
  return fetch(`http://localhost${API_BASE}${path}`, {
    method: "POST",
    headers: {
      [MOCK_HEADER.tenant]: tenant,
      [MOCK_HEADER.user]: userId,
      "Content-Type": "application/json",
      "Idempotency-Key": key ?? globalThis.crypto.randomUUID(),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

function startReview() {
  const index = mockDb.appraisalReviews.findIndex((row) => row.id === reviewId);
  mockDb.appraisalReviews[index] = AppraisalReviewSchema.parse({
    ...mockDb.appraisalReviews[index],
    status: "not_started",
    selfComments: null,
    managerComments: null,
    overallRating: null,
    completedAt: null,
    signedOffAt: null,
  });
}

describe("M50 reviews", () => {
  it("takes a review from self review through manager review to sign-off", async () => {
    startReview();
    expect((await post(`${reviewPath}/sign-off`, tom)).status).toBe(409);
    const selfPath = `${reviewPath}/self-review`;
    expect((await post(selfPath, helen, { comments: "Private" })).status).toBe(403);
    expect((await post(selfPath, tom, { comments: "  " })).status).toBe(422);
    const submitted = await post(selfPath, tom, { comments: "  Reflection  " });
    expect(submitted.status).toBe(200);
    expect(AppraisalReviewSchema.parse(await submitted.json())).toMatchObject({
      selfComments: "Reflection",
      status: "manager_review",
    });
    const managerPath = `${reviewPath}/manager-review`;
    expect((await post(managerPath, tom, { comments: "Private", overallRating: 4 })).status).toBe(
      403,
    );
    for (const overallRating of [0, 6, 3.5]) {
      const response = await post(managerPath, helen, { comments: "Private", overallRating });
      expect(response.status).toBe(422);
      expect(await response.json()).toEqual({
        error: {
          code: "invalid_request",
          message: "The request is not valid.",
          details: [{ path: "overallRating", message: "Invalid appraisal field" }],
        },
      });
    }
    const completed = await post(managerPath, helen, {
      comments: "  Feedback  ",
      overallRating: 5,
    });
    expect(completed.status).toBe(200);
    expect(AppraisalReviewSchema.parse(await completed.json())).toMatchObject({
      managerComments: "Feedback",
      overallRating: 5,
      status: "completed",
    });
    expect((await post(`${reviewPath}/sign-off`, helen)).status).toBe(403);
    const signed = await post(`${reviewPath}/sign-off`, tom);
    expect(signed.status).toBe(200);
    const row = AppraisalReviewSchema.parse(await signed.json());
    expect(row.status).toBe("signed_off");
    expect(row.signedOffAt).not.toBeNull();
  });

  it("rejects self review in a closed cycle and hides foreign reviews", async () => {
    startReview();
    const index = mockDb.appraisalCycles.findIndex((row) => row.id === cycleId);
    mockDb.appraisalCycles[index] = { ...mockDb.appraisalCycles[index]!, status: "closed" };
    const responseInClosedCycle = await post(`${reviewPath}/self-review`, tom, {
      comments: "Private",
    });
    expect(responseInClosedCycle.status).toBe(409);
    const foreign = mockDb.appraisalReviews.find((row) => row.tenantId !== tenant)!;
    const response = await post(`/appraisal-reviews/${foreign.id}/sign-off`, helen);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: { code: "not_found", message: "Not found." } });
  });
});

describe("M50 AI decisions", () => {
  it("only records a manager's decision and replays the original result", async () => {
    const index = mockDb.appraisalAiSuggestions.findIndex((row) => row.tenantId === tenant);
    const suggestion = AppraisalAiSuggestionSchema.parse({
      ...mockDb.appraisalAiSuggestions[index],
      kind: "pd_suggestion",
      observationId: null,
      appraisalReviewId: reviewId,
      decision: "pending",
      decidedAt: null,
      decidedByStaffProfileId: null,
    });
    mockDb.appraisalAiSuggestions[index] = suggestion;
    const unchanged = structuredClone({
      goals: mockDb.staffGoals,
      observations: mockDb.staffObservations,
      reviews: mockDb.appraisalReviews,
    });
    const path = `/appraisal-ai-suggestions/${suggestion.id}/decision`;
    expect((await post(path, tom, { decision: "accepted" })).status).toBe(404);
    expect((await post(path, helen, { decision: "edited" })).status).toBe(422);
    const accepted = await post(path, helen, { decision: "accepted" }, "decide");
    expect(accepted.status).toBe(200);
    const row = AppraisalAiSuggestionSchema.parse(await accepted.json());
    expect(row.decision).toBe("accepted");
    expect(row.decidedAt).not.toBeNull();
    expect(row.decidedByStaffProfileId).not.toBeNull();
    const replay = await post(path, helen, { decision: "rejected" }, "decide");
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(row);
    expect((await post(path, helen, { decision: "rejected" })).status).toBe(409);
    expect(mockDb.staffGoals).toEqual(unchanged.goals);
    expect(mockDb.staffObservations).toEqual(unchanged.observations);
    expect(mockDb.appraisalReviews).toEqual(unchanged.reviews);
  });
});
