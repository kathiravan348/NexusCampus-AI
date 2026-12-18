import {
  ExchangeAgreementInputSchema,
  ExchangeAgreementPatchSchema,
  ExchangeAgreementSchema,
  ExchangeEnrolmentInputSchema,
  ExchangeEnrolmentStatusInputSchema,
  ExchangeEnrolmentSchema,
  CreditTransferDecisionInputSchema,
  CreditTransferSchema,
  MobilityChecklistDecisionInputSchema,
  MobilityChecklistSchema,
} from "@nexus/contracts";
import { ApiFailure } from "../context";
import { mockDb } from "../db";
import { create, input, tenantRow, update } from "./m53-writes";
import { MANAGE, DECIDE, writeM69, type Context } from "./m69-writes";
import { newId } from "./write";

function addAgreement(ctx: Context) {
  const body = input(ExchangeAgreementInputSchema, ctx.raw);
  const row = input(ExchangeAgreementSchema, {
    ...body,
    id: newId("exchange-agreement"),
    tenantId: ctx.tenantId,
    status: "draft",
    createdAt: ctx.now,
  });
  return create(mockDb.exchangeAgreements, row, "exchangeAgreement");
}

function patchAgreement(ctx: Context) {
  const old = tenantRow(mockDb.exchangeAgreements, ctx.tenantId, ctx.id);
  const body = input(ExchangeAgreementPatchSchema, ctx.raw);
  const transitions = { draft: "active", active: "expired", expired: null };
  if (
    body.status !== undefined &&
    body.status !== old.status &&
    body.status !== transitions[old.status]
  )
    throw new ApiFailure("conflict");
  const row = input(ExchangeAgreementSchema, { ...old, ...body });
  return update(mockDb.exchangeAgreements, old, row, "exchangeAgreement", Object.keys(body));
}

function nominate(ctx: Context) {
  const body = input(ExchangeEnrolmentInputSchema, ctx.raw);
  const agreement = tenantRow(mockDb.exchangeAgreements, ctx.tenantId, body.agreementId);
  tenantRow(mockDb.learners, ctx.tenantId, body.learnerId);
  if (
    agreement.status !== "active" ||
    (agreement.direction !== "both" && agreement.direction !== body.direction)
  )
    throw new ApiFailure("conflict");
  if (
    mockDb.exchangeEnrolments.some(
      (e) =>
        e.tenantId === ctx.tenantId &&
        e.agreementId === body.agreementId &&
        e.learnerId === body.learnerId &&
        e.status !== "completed" &&
        e.status !== "withdrawn",
    )
  )
    throw new ApiFailure("conflict");
  const row = input(ExchangeEnrolmentSchema, {
    ...body,
    id: newId("exchange-enrolment"),
    tenantId: ctx.tenantId,
    status: "nominated",
    createdAt: ctx.now,
    updatedAt: ctx.now,
  });
  return create(mockDb.exchangeEnrolments, row, "exchangeEnrolment");
}

function setStatus(ctx: Context) {
  const old = tenantRow(mockDb.exchangeEnrolments, ctx.tenantId, ctx.id);
  const { status } = input(ExchangeEnrolmentStatusInputSchema, ctx.raw);
  const transitions: Record<string, string[]> = {
    nominated: ["accepted", "withdrawn"],
    accepted: ["in_progress", "withdrawn"],
    in_progress: ["completed", "withdrawn"],
    completed: [],
    withdrawn: [],
  };
  if (!transitions[old.status]?.includes(status)) throw new ApiFailure("conflict");
  const row = input(ExchangeEnrolmentSchema, { ...old, status, updatedAt: ctx.now });
  return update(mockDb.exchangeEnrolments, old, row, "exchangeEnrolment", ["status", "updatedAt"]);
}

function decideTransfer(ctx: Context) {
  const old = tenantRow(mockDb.creditTransfers, ctx.tenantId, ctx.id);
  if (old.status !== "requested") throw new ApiFailure("conflict");
  const { decision, ...body } = input(CreditTransferDecisionInputSchema, ctx.raw);
  if (body.mappedCourseId !== null) tenantRow(mockDb.subjects, ctx.tenantId, body.mappedCourseId);
  const row = input(CreditTransferSchema, {
    ...old,
    ...body,
    status: decision,
    grantedCredits: body.grantedCredits ?? null,
    reason: body.reason ?? null,
    decidedByStaffProfileId: ctx.staffId,
    decidedAt: ctx.now,
  });
  return update(mockDb.creditTransfers, old, row, "creditTransfer", [
    "status",
    "grantedCredits",
    "mappedCourseId",
    "reason",
    "decidedByStaffProfileId",
    "decidedAt",
  ]);
}

function decideChecklist(ctx: Context) {
  const old = tenantRow(mockDb.mobilityChecklists, ctx.tenantId, ctx.id);
  if (old.decision !== "pending") throw new ApiFailure("conflict");
  const body = input(MobilityChecklistDecisionInputSchema, ctx.raw);
  const row = input(MobilityChecklistSchema, {
    ...old,
    ...body,
    decidedByStaffProfileId: ctx.staffId,
    decidedAt: ctx.now,
  });
  return update(mockDb.mobilityChecklists, old, row, "mobilityChecklist", [
    "decision",
    "decidedByStaffProfileId",
    "decidedAt",
  ]);
}

export const m69MobilityWriteHandlers = [
  writeM69("post", "/exchange-agreements", MANAGE, addAgreement),
  writeM69("patch", "/exchange-agreements/:id", MANAGE, patchAgreement),
  writeM69("post", "/exchange-enrolments", MANAGE, nominate),
  writeM69("post", "/exchange-enrolments/:id/status", MANAGE, setStatus),
  writeM69("post", "/credit-transfers/:id/decide", DECIDE, decideTransfer),
  writeM69("post", "/mobility-checklists/:id/decide", MANAGE, decideChecklist),
];
