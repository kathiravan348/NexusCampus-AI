import {
  AppraisalAiDecisionInputSchema,
  AppraisalAiSuggestionSchema,
  AppraisalReviewSchema,
  ManagerReviewInputSchema,
  SelfReviewInputSchema,
} from "@nexus/contracts";
import { ApiFailure } from "../context";
import { mockDb } from "../db";
import {
  appraisalRecord,
  appraisalTimestamp,
  invalidAppraisalBody,
  ownsEmployment,
  postAppraisal,
  replaceAppraisalRecord,
} from "./m50-writes";

export const m50ReviewWriteHandlers = [
  postAppraisal("/appraisal-reviews/:id/self-review", (ctx, id) => {
    const row = appraisalRecord(mockDb.appraisalReviews, ctx.tenantId, id);
    if (!ownsEmployment(ctx, row.staffEmploymentId)) {
      throw new ApiFailure(ctx.manager ? "forbidden" : "not_found");
    }
    const cycle = appraisalRecord(mockDb.appraisalCycles, ctx.tenantId, row.appraisalCycleId);
    if (cycle.status !== "open" || (row.status !== "not_started" && row.status !== "self_review")) {
      throw new ApiFailure("conflict");
    }
    const input = SelfReviewInputSchema.safeParse(ctx.raw);
    if (!input.success) return invalidAppraisalBody(input.error);
    const next = AppraisalReviewSchema.parse({
      ...row,
      selfComments: input.data.comments,
      status: "manager_review",
      updatedAt: appraisalTimestamp(ctx.now, row.updatedAt),
    });
    return replaceAppraisalRecord(mockDb.appraisalReviews, row, next);
  }),
  postAppraisal("/appraisal-reviews/:id/manager-review", (ctx, id) => {
    const row = appraisalRecord(mockDb.appraisalReviews, ctx.tenantId, id);
    if (!ctx.manager && !ownsEmployment(ctx, row.staffEmploymentId)) {
      throw new ApiFailure("not_found");
    }
    if (!ctx.manager || row.reviewerStaffProfileId !== ctx.staffProfileId) {
      throw new ApiFailure("forbidden");
    }
    if (row.status !== "manager_review") throw new ApiFailure("conflict");
    const input = ManagerReviewInputSchema.safeParse(ctx.raw);
    if (!input.success) return invalidAppraisalBody(input.error);
    const at = appraisalTimestamp(ctx.now, row.updatedAt);
    const next = AppraisalReviewSchema.parse({
      ...row,
      managerComments: input.data.comments,
      overallRating: input.data.overallRating,
      status: "completed",
      completedAt: at,
      updatedAt: at,
    });
    return replaceAppraisalRecord(mockDb.appraisalReviews, row, next);
  }),
  postAppraisal("/appraisal-reviews/:id/sign-off", (ctx, id) => {
    const row = appraisalRecord(mockDb.appraisalReviews, ctx.tenantId, id);
    if (!ownsEmployment(ctx, row.staffEmploymentId)) {
      throw new ApiFailure(ctx.manager ? "forbidden" : "not_found");
    }
    if (row.status !== "completed") throw new ApiFailure("conflict");
    const at = appraisalTimestamp(ctx.now, row.updatedAt);
    const signedOffAt = appraisalTimestamp(at, row.completedAt ?? at);
    const next = AppraisalReviewSchema.parse({
      ...row,
      status: "signed_off",
      signedOffAt,
      updatedAt: signedOffAt,
    });
    return replaceAppraisalRecord(mockDb.appraisalReviews, row, next);
  }),
  postAppraisal("/appraisal-ai-suggestions/:id/decision", (ctx, id) => {
    if (!ctx.manager) throw new ApiFailure("not_found");
    const row = appraisalRecord(mockDb.appraisalAiSuggestions, ctx.tenantId, id);
    if (row.decision !== "pending") throw new ApiFailure("conflict");
    const input = AppraisalAiDecisionInputSchema.safeParse(ctx.raw);
    if (!input.success) return invalidAppraisalBody(input.error);
    const next = AppraisalAiSuggestionSchema.parse({
      ...row,
      decision: input.data.decision,
      decidedByStaffProfileId: ctx.staffProfileId,
      decidedAt: appraisalTimestamp(ctx.now, row.createdAt),
    });
    return replaceAppraisalRecord(mockDb.appraisalAiSuggestions, row, next);
  }),
];
