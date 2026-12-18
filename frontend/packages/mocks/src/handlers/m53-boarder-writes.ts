import {
  OutPassDecisionInputSchema,
  OutPassRequestInputSchema,
  OutPassSchema,
  RollCallInputSchema,
  RollCallMarkInputSchema,
  RollCallMarkSchema,
  RollCallSchema,
  type OutPass,
} from "@nexus/contracts";
import { ApiFailure } from "../context";
import { mockDb } from "../db";
import { ownLearnerIds } from "./m37";
import { wardenBlockIds } from "./m53";
import {
  activeProfile,
  allocated,
  create,
  input,
  MANAGE,
  tenantRow,
  update,
  writeM53,
  type Context,
} from "./m53-writes";
import { json, newId } from "./write";

const RECORD = "m53.rollcall.record";
const REQUEST = "m53.outpass.request";
const APPROVE = "m53.outpass.approve";

function scopeBlock(ctx: Context, blockId: string) {
  tenantRow(mockDb.hostelBlocks, ctx.tenantId, blockId);
  if (!ctx.viewer.permissions.has(MANAGE) && !wardenBlockIds(ctx.viewer).has(blockId))
    throw new ApiFailure("not_found");
}

function start(ctx: Context) {
  const body = input(RollCallInputSchema, ctx.raw);
  scopeBlock(ctx, body.blockId);
  const existing = mockDb.rollCalls.find(
    (r) => r.tenantId === ctx.tenantId && r.clientId === body.clientId,
  );
  if (existing) {
    scopeBlock(ctx, existing.blockId);
    if (existing.deviceId !== body.deviceId) throw new ApiFailure("conflict");
    return json(input(RollCallSchema, existing));
  }
  const row = input(RollCallSchema, {
    ...body,
    id: body.clientId,
    tenantId: ctx.tenantId,
    takenByStaffProfileId: ctx.staffId,
  });
  return create(mockDb.rollCalls, row, "rollCall");
}

function mark(ctx: Context) {
  const body = input(RollCallMarkInputSchema, ctx.raw);
  const call = tenantRow(mockDb.rollCalls, ctx.tenantId, body.rollCallId);
  scopeBlock(ctx, call.blockId);
  const existing = mockDb.rollCallMarks.find(
    (r) => r.tenantId === ctx.tenantId && r.clientId === body.clientId,
  );
  if (existing) {
    scopeBlock(ctx, tenantRow(mockDb.rollCalls, ctx.tenantId, existing.rollCallId).blockId);
    if (existing.deviceId !== body.deviceId) throw new ApiFailure("conflict");
    return json(input(RollCallMarkSchema, existing));
  }
  tenantRow(mockDb.learners, ctx.tenantId, body.learnerId);
  if (!allocated(ctx.tenantId, body.learnerId, call.blockId)) throw new ApiFailure("conflict");
  const row = input(RollCallMarkSchema, {
    ...body,
    id: newId("roll-call-mark"),
    tenantId: ctx.tenantId,
  });
  return create(mockDb.rollCallMarks, row, "rollCallMark");
}

function guardian(ctx: Context, learnerId: string) {
  const learner = tenantRow(mockDb.learners, ctx.tenantId, learnerId);
  return (
    learner.personId !== ctx.viewer.personId &&
    ownLearnerIds(ctx.viewer).has(learnerId) &&
    mockDb.roleProfiles.some(
      (r) =>
        r.personId === ctx.viewer.personId &&
        r.kind === "guardian" &&
        activeProfile(ctx.tenantId, ctx.today, r),
    )
  );
}

function requestPass(ctx: Context) {
  const body = input(OutPassRequestInputSchema, ctx.raw);
  const learner = tenantRow(mockDb.learners, ctx.tenantId, body.learnerId);
  const self =
    learner.personId === ctx.viewer.personId &&
    ownLearnerIds(ctx.viewer).has(learner.id) &&
    mockDb.roleProfiles.some(
      (r) =>
        r.id === learner.roleProfileId &&
        r.kind === "learner" &&
        activeProfile(ctx.tenantId, ctx.today, r),
    );
  if (!guardian(ctx, learner.id) && !self && !(ctx.staffId && ctx.viewer.permissions.has(MANAGE)))
    throw new ApiFailure("not_found");
  if (body.collectorKind === "authorised_person") {
    tenantRow(mockDb.authorisedPickups, ctx.tenantId, body.collectorRefId);
  }
  if (body.collectorKind === "guardian") {
    const reference = body.collectorRefId;
    const exists =
      mockDb.roleProfiles.some(
        (r) =>
          r.tenantId === ctx.tenantId &&
          r.kind === "guardian" &&
          (r.id === reference || r.personId === reference),
      ) ||
      mockDb.guardianRelationships.some((r) => r.tenantId === ctx.tenantId && r.id === reference);
    if (!exists) throw new ApiFailure("not_found");
  }
  const row = input(OutPassSchema, {
    ...body,
    id: newId("out-pass"),
    tenantId: ctx.tenantId,
    status: "requested",
    guardianApprovedAt: null,
    decidedByStaffProfileId: null,
    decidedAt: null,
    leftAt: null,
    returnedAt: null,
    createdAt: ctx.now,
    updatedAt: ctx.now,
  });
  return create(mockDb.outPasses, row, "outPass");
}

function updatePass(old: OutPass, changes: Partial<OutPass>, ctx: Context) {
  const row = input(OutPassSchema, { ...old, ...changes, updatedAt: ctx.now });
  return update(mockDb.outPasses, old, row, "outPass", [...Object.keys(changes), "updatedAt"]);
}

function approveGuardian(ctx: Context) {
  const old = tenantRow(mockDb.outPasses, ctx.tenantId, ctx.id);
  if (!guardian(ctx, old.learnerId)) throw new ApiFailure("not_found");
  if (old.status !== "requested" || old.guardianApprovedAt !== null)
    throw new ApiFailure("conflict");
  return updatePass(old, { guardianApprovedAt: ctx.now }, ctx);
}

function decide(ctx: Context) {
  const old = tenantRow(mockDb.outPasses, ctx.tenantId, ctx.id);
  if (old.status !== "requested") throw new ApiFailure("conflict");
  const { decision } = input(OutPassDecisionInputSchema, ctx.raw);
  if (decision === "approved" && !old.guardianApprovedAt) {
    const learner = tenantRow(mockDb.learners, ctx.tenantId, old.learnerId);
    const person = tenantRow(mockDb.people, ctx.tenantId, learner.personId);
    const cutoff = String(Number(ctx.today.slice(0, 4)) - 18) + ctx.today.slice(4);
    if (!person.dateOfBirth || person.dateOfBirth > cutoff) throw new ApiFailure("conflict");
  }
  return updatePass(
    old,
    { status: decision, decidedAt: ctx.now, decidedByStaffProfileId: ctx.staffId ?? null },
    ctx,
  );
}

export const m53BoarderWriteHandlers = [
  writeM53("post", "/roll-calls", RECORD, start, true),
  writeM53("post", "/roll-call-marks", RECORD, mark, true),
  writeM53("post", "/out-passes", REQUEST, requestPass),
  writeM53("post", "/out-passes/:id/guardian-approve", REQUEST, approveGuardian),
  writeM53("post", "/out-passes/:id/decide", APPROVE, decide),
];
