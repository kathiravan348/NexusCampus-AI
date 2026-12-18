import {
  RiskAssessmentInputSchema,
  RiskAssessmentSchema,
  TripAiDraftDecisionInputSchema,
  TripAiDraftSchema,
} from "@nexus/contracts";
import { mockDb } from "../db";
import { ApiFailure } from "../context";
import { create, input, tenantRow, update } from "./m53-writes";
import { currentVersion, MANAGE, writeM66, type Context } from "./m66-writes";
import { newId } from "./write";

function assessment(
  ctx: Context,
  tripVersionId: string,
  hazards: unknown,
  aiDraftId: string | null,
) {
  return input(RiskAssessmentSchema, {
    id: newId("risk-assessment"),
    tenantId: ctx.tenantId,
    tripVersionId,
    hazards,
    aiDraftId,
    approvedByStaffProfileId: null,
    approvedAt: null,
    createdAt: ctx.now,
  });
}

function addRisk(ctx: Context) {
  const body = input(RiskAssessmentInputSchema, ctx.raw);
  const trip = tenantRow(mockDb.trips, ctx.tenantId, body.tripId);
  return create(
    mockDb.riskAssessments,
    assessment(ctx, currentVersion(trip).id, body.hazards, null),
    "riskAssessment",
  );
}

function approve(ctx: Context) {
  const old = tenantRow(mockDb.riskAssessments, ctx.tenantId, ctx.id);
  if (old.approvedAt !== null) throw new ApiFailure("conflict");
  const row = input(RiskAssessmentSchema, {
    ...old,
    approvedAt: ctx.now,
    approvedByStaffProfileId: ctx.staffId,
  });
  return update(mockDb.riskAssessments, old, row, "riskAssessment", [
    "approvedAt",
    "approvedByStaffProfileId",
  ]);
}

function decide(ctx: Context) {
  const old = tenantRow(mockDb.tripAiDrafts, ctx.tenantId, ctx.id);
  if (old.decision !== "pending") throw new ApiFailure("conflict");
  const body = input(TripAiDraftDecisionInputSchema, ctx.raw);
  const row = input(TripAiDraftSchema, {
    ...old,
    decision: body.decision,
    decidedAt: ctx.now,
    decidedByStaffProfileId: ctx.staffId,
  });
  const risk =
    body.decision === "rejected"
      ? null
      : assessment(ctx, old.tripVersionId, body.hazards ?? old.hazards, old.id);
  const result = update(mockDb.tripAiDrafts, old, row, "tripAiDraft", [
    "decision",
    "hazards",
    "decidedAt",
    "decidedByStaffProfileId",
  ]);
  return {
    ...result,
    apply: () => {
      result.apply();
      if (risk) mockDb.riskAssessments.push(risk);
    },
  };
}

export const m66RiskWriteHandlers = [
  writeM66("post", "/risk-assessments", MANAGE, addRisk),
  writeM66("post", "/risk-assessments/:id/approve", MANAGE, approve),
  writeM66("post", "/trip-ai-drafts/:id/decide", MANAGE, decide),
];
