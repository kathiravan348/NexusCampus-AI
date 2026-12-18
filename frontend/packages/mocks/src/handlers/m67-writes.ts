import {
  GuidanceSessionInputSchema,
  GuidanceSessionPatchSchema,
  GuidanceSessionSchema,
  JobMatchDecisionInputSchema,
  JobMatchSchema,
  PlacementApplicationSchema,
  PlacementDriveInputSchema,
  PlacementDrivePatchSchema,
  PlacementDriveSchema,
  PlacementOfferInputSchema,
  PlacementOfferSchema,
  RecruiterInputSchema,
  RecruiterPatchSchema,
  RecruiterSchema,
  RoundResultInputSchema,
} from "@nexus/contracts";
import { ApiFailure, type Viewer } from "../context";
import { mockDb } from "../db";
import { checkOfferLetterFile } from "./m67-files";
import { ownLearners, staffProfileId } from "./m67";
import { input, save, tenantRow } from "./m64-ticket-writes";
import { invalidWalletInput } from "./m56-writes";
import { appendAudit, json, newId, writeRoute } from "./write";

export { input, tenantRow };
const MANAGE = "m67.placement.manage";
const DECIDE = "m67.match.decide";
export const SUBMIT = "m67.application.submit";
export interface Context {
  viewer: Viewer;
  actor: string;
  id: string;
  raw: unknown;
  now: string;
}
type Row = { id: string; tenantId: string };
type Result = ReturnType<typeof save> & { check: (ctx: Context) => void };
const states = new WeakMap<
  object,
  {
    replay: Map<string, Result>;
    pending: Map<string, Promise<unknown>>;
  }
>();

export function scopedSave<T extends Row>(
  rows: T[],
  row: T,
  targetType: string,
  previous?: T,
  fields = Object.keys(row),
  scope: (ctx: Context, current: T) => boolean = () => true,
): Result {
  return {
    ...save(rows, row, targetType, previous, fields),
    check: (ctx) => {
      const current = tenantRow(rows, ctx.viewer.tenantId, row.id);
      if (!scope(ctx, current) || !scope(ctx, row)) throw new ApiFailure("not_found");
    },
  };
}

export function writeM67(
  method: "post" | "patch",
  path: string,
  permission: string,
  action: (ctx: Context) => Result,
) {
  return writeRoute(
    method,
    path,
    { module: "M67", permission },
    async ({ viewer, request, params, url }) => {
      const actor = permission === SUBMIT ? [...ownLearners(viewer)][0] : staffProfileId(viewer);
      if (!actor) throw new ApiFailure("forbidden");
      const key = request.headers.get("Idempotency-Key")?.trim();
      if (!key) return invalidWalletInput("Idempotency-Key");
      const { tenantId, userId } = viewer;
      const replayKey = JSON.stringify([tenantId, userId, method, url.pathname, key]);
      const raw: unknown = await request.json().catch(() => undefined);
      let state = states.get(mockDb.recruiters);
      if (!state) {
        state = { replay: new Map(), pending: new Map() };
        states.set(mockDb.recruiters, state);
      }
      const { replay, pending } = state;
      const write = (pending.get(tenantId) ?? Promise.resolve()).then(async () => {
        const ctx = { viewer, actor, raw, id: params["id"] ?? "", now: new Date().toISOString() };
        const cached = replay.get(replayKey);
        if (cached) {
          cached.check(ctx);
          return json(cached.row, cached.status);
        }
        const result = action(ctx);
        await appendAudit(viewer, {
          module: "M67",
          action: permission,
          targetType: result.targetType,
          targetId: result.row.id,
          fields: result.fields,
        });
        result.apply();
        replay.set(replayKey, result);
        return json(result.row, result.status);
      });
      const tail = write.catch(() => undefined);
      pending.set(tenantId, tail);
      try {
        return await write;
      } catch (error) {
        if (error instanceof Response) return error;
        throw error;
      } finally {
        if (pending.get(tenantId) === tail) pending.delete(tenantId);
      }
    },
  );
}

function recruiter(ctx: Context, patch: boolean) {
  const { tenantId } = ctx.viewer;
  const previous = patch ? tenantRow(mockDb.recruiters, tenantId, ctx.id) : undefined;
  const data = patch ? input(RecruiterPatchSchema, ctx.raw) : input(RecruiterInputSchema, ctx.raw);
  const row = input(RecruiterSchema, {
    status: "active",
    ...previous,
    ...data,
    tenantId,
    id: previous?.id ?? newId("recruiter"),
    createdAt: previous?.createdAt ?? ctx.now,
  });
  return scopedSave(mockDb.recruiters, row, "recruiter", previous, Object.keys(data));
}

function drive(ctx: Context, patch: boolean) {
  const { tenantId } = ctx.viewer;
  const previous = patch ? tenantRow(mockDb.placementDrives, tenantId, ctx.id) : undefined;
  const data = patch
    ? input(PlacementDrivePatchSchema, ctx.raw)
    : input(PlacementDriveInputSchema, ctx.raw);
  const row = input(PlacementDriveSchema, {
    status: "draft",
    ...previous,
    ...data,
    tenantId,
    id: previous?.id ?? newId("placement-drive"),
    createdAt: previous?.createdAt ?? ctx.now,
    updatedAt: ctx.now,
  });
  if (!previous) {
    if (tenantRow(mockDb.recruiters, tenantId, row.recruiterId).status !== "active")
      throw new ApiFailure("conflict");
  } else {
    const next = { draft: "open", open: "closed", closed: "completed", completed: null };
    if (row.status !== previous.status && row.status !== next[previous.status])
      throw new ApiFailure("conflict");
    if (
      ["closed", "completed"].includes(previous.status) &&
      Object.keys(data).some((k) => k !== "status")
    )
      throw new ApiFailure("conflict");
    if (
      mockDb.placementApplications.some(
        (a) =>
          a.tenantId === tenantId && a.driveId === row.id && a.currentRound > row.rounds.length,
      )
    )
      throw new ApiFailure("conflict");
  }
  return scopedSave(mockDb.placementDrives, row, "placementDrive", previous, [
    ...Object.keys(data),
    "updatedAt",
  ]);
}

function result(ctx: Context) {
  const { tenantId } = ctx.viewer;
  const previous = tenantRow(mockDb.placementApplications, tenantId, ctx.id);
  const drive = tenantRow(mockDb.placementDrives, tenantId, previous.driveId);
  const { outcome } = input(RoundResultInputSchema, ctx.raw);
  let currentRound = previous.currentRound;
  if (outcome === "shortlist") {
    if (previous.status !== "applied") throw new ApiFailure("conflict");
  } else {
    if (!["shortlisted", "in_rounds"].includes(previous.status)) throw new ApiFailure("conflict");
    if (outcome === "advance" && ++currentRound > drive.rounds.length)
      throw new ApiFailure("conflict");
  }
  const decided = outcome === "selected" || outcome === "not_selected";
  const row = input(PlacementApplicationSchema, {
    ...previous,
    currentRound,
    status: outcome === "shortlist" ? "shortlisted" : outcome === "advance" ? "in_rounds" : outcome,
    decidedByStaffProfileId: decided ? ctx.actor : null,
    updatedAt: ctx.now,
  });
  return scopedSave(mockDb.placementApplications, row, "placementApplication", previous, [
    "status",
    "currentRound",
    "decidedByStaffProfileId",
    "updatedAt",
  ]);
}

function offer(ctx: Context) {
  const { tenantId } = ctx.viewer;
  const data = input(PlacementOfferInputSchema, ctx.raw);
  const application = tenantRow(mockDb.placementApplications, tenantId, data.applicationId);
  if (data.offerLetterFileId !== null)
    checkOfferLetterFile(tenantId, application.id, data.offerLetterFileId);
  if (
    application.status !== "selected" ||
    mockDb.placementOffers.some(
      (o) =>
        o.tenantId === tenantId &&
        o.applicationId === application.id &&
        ["offered", "accepted"].includes(o.status),
    )
  )
    throw new ApiFailure("conflict");
  const row = input(PlacementOfferSchema, {
    ...data,
    tenantId,
    id: newId("placement-offer"),
    status: "offered",
    respondedAt: null,
    createdAt: ctx.now,
  });
  return scopedSave(mockDb.placementOffers, row, "placementOffer");
}

function revoke(ctx: Context) {
  const previous = tenantRow(mockDb.placementOffers, ctx.viewer.tenantId, ctx.id);
  if (previous.status !== "offered") throw new ApiFailure("conflict");
  const row = input(PlacementOfferSchema, { ...previous, status: "revoked" });
  return scopedSave(mockDb.placementOffers, row, "placementOffer", previous, ["status"]);
}

function guidance(ctx: Context, patch: boolean) {
  const { tenantId } = ctx.viewer;
  const previous = patch ? tenantRow(mockDb.guidanceSessions, tenantId, ctx.id) : undefined;
  if (previous && previous.counsellorStaffProfileId !== ctx.actor)
    throw new ApiFailure("not_found");
  const data = patch
    ? input(GuidanceSessionPatchSchema, ctx.raw)
    : input(GuidanceSessionInputSchema, ctx.raw);
  const row = input(GuidanceSessionSchema, {
    ...previous,
    ...data,
    tenantId,
    id: previous?.id ?? newId("guidance-session"),
    counsellorStaffProfileId: ctx.actor,
  });
  tenantRow(mockDb.learners, tenantId, row.learnerId);
  return scopedSave(
    mockDb.guidanceSessions,
    row,
    "guidanceSession",
    previous,
    Object.keys(data),
    (context, current) => current.counsellorStaffProfileId === context.actor,
  );
}

function decide(ctx: Context) {
  const previous = tenantRow(mockDb.jobMatches, ctx.viewer.tenantId, ctx.id);
  if (previous.decision !== "pending") throw new ApiFailure("conflict");
  const data = input(JobMatchDecisionInputSchema, ctx.raw);
  const row = input(JobMatchSchema, {
    ...previous,
    ...data,
    decidedByStaffProfileId: ctx.actor,
    decidedAt: ctx.now,
  });
  return scopedSave(mockDb.jobMatches, row, "jobMatch", previous, [
    "decision",
    "decidedByStaffProfileId",
    "decidedAt",
  ]);
}

export const m67WriteHandlers = [
  writeM67("post", "/recruiters", MANAGE, (ctx) => recruiter(ctx, false)),
  writeM67("patch", "/recruiters/:id", MANAGE, (ctx) => recruiter(ctx, true)),
  writeM67("post", "/placement-drives", MANAGE, (ctx) => drive(ctx, false)),
  writeM67("patch", "/placement-drives/:id", MANAGE, (ctx) => drive(ctx, true)),
  writeM67("post", "/placement-applications/:id/result", MANAGE, result),
  writeM67("post", "/placement-offers", MANAGE, offer),
  writeM67("post", "/placement-offers/:id/revoke", MANAGE, revoke),
  writeM67("post", "/guidance-sessions", MANAGE, (ctx) => guidance(ctx, false)),
  writeM67("patch", "/guidance-sessions/:id", MANAGE, (ctx) => guidance(ctx, true)),
  writeM67("post", "/job-matches/:id/decide", DECIDE, decide),
];
