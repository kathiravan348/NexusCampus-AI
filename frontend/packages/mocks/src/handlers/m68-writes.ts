import {
  EmployerReviewInputSchema,
  EmployerReviewSchema,
  InternshipInputSchema,
  InternshipPatchSchema,
  InternshipSchema,
  LogbookEntrySchema,
  LogbookReturnInputSchema,
  LogbookSummaryDecisionInputSchema,
  LogbookSummarySchema,
  type Internship,
} from "@nexus/contracts";
import { mentoredIds } from "./m68";
import type { ZodType } from "zod";
import { ApiFailure, apiError, tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";
import { found } from "./route";
import { appendAudit, json, newId, writeRoute } from "./write";

export const MANAGE = "m68.internship.manage";
export const READ = "m68.internship.read";

export interface Context {
  viewer: Viewer;
  tenantId: string;
  staffId: string;
  id: string | undefined;
  raw: unknown;
  now: string;
}

interface Result {
  row: { id: string };
  status: 200 | 201;
  targetType: string;
  fields: string[];
  apply: () => void;
}

const states = new WeakMap<
  object,
  {
    rows: Map<string, Result["row"]>;
    pending: Map<string, Promise<unknown>>;
  }
>();

export function input<T>(schema: ZodType<T>, raw: unknown): T {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw apiError(
      422,
      "invalid_request",
      parsed.error.issues.map(({ path }) => ({
        path: path.join(".") || "body",
        message: "Invalid field",
      })),
    );
  }
  return parsed.data;
}

export function tenantRow<T extends { tenantId: string; id: string }>(
  rows: readonly T[],
  tenantId: string,
  id: string | null | undefined,
): T {
  return found(rows.find((row) => row.tenantId === tenantId && row.id === id));
}

export function writeM68(
  method: "post" | "patch",
  path: string,
  permission: string,
  action: (ctx: Context) => Result | Response,
  learner = false,
  scope: (viewer: Viewer, id: string | undefined) => void = () => undefined,
) {
  return writeRoute(
    method,
    path,
    { module: "M68", permission: permission === READ ? null : permission },
    async (ctx) => {
      const { viewer, request, url, params } = ctx;
      const { tenantId, userId, personId } = viewer;
      if (
        !viewer.permissions.has(permission) &&
        !(permission === READ && viewer.permissions.has(MANAGE))
      )
        throw new ApiFailure("forbidden");
      const today = tenantDate(tenantId, new Date());
      const staff = mockDb.roleProfiles.find(
        (row) =>
          row.tenantId === tenantId &&
          row.personId === personId &&
          row.kind === "staff" &&
          row.status === "active" &&
          row.effectiveFrom <= today &&
          (row.effectiveTo === null || row.effectiveTo >= today),
      );
      if (!learner && !staff) throw new ApiFailure("forbidden");
      scope(viewer, params["id"]);
      const key = request.headers.get("Idempotency-Key")?.trim();
      if (!learner && !key)
        return apiError(422, "invalid_request", [
          { path: "Idempotency-Key", message: "Invalid field" },
        ]);
      const replay = learner ? null : JSON.stringify([tenantId, userId, method, url.pathname, key]);
      const raw: unknown = await request.json().catch(() => undefined);
      let state = states.get(mockDb.internships);
      if (!state) {
        state = { rows: new Map(), pending: new Map() };
        states.set(mockDb.internships, state);
      }
      const { rows, pending } = state;
      const write = (pending.get(tenantId) ?? Promise.resolve()).then(async () => {
        scope(viewer, params["id"]);
        const cached = replay === null ? undefined : rows.get(replay);
        if (cached) {
          return json(cached);
        }
        const result = action({
          viewer,
          tenantId,
          staffId: staff?.id ?? "",
          id: params["id"],
          raw,
          now: new Date().toISOString(),
        });
        if (result instanceof Response) return result;
        result.apply();
        await appendAudit(viewer, {
          module: "M68",
          action: permission === READ && viewer.permissions.has(MANAGE) ? MANAGE : permission,
          targetType: result.targetType,
          targetId: result.row.id,
          fields: result.fields,
        });
        if (replay !== null) rows.set(replay, result.row);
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

export function create<T extends { id: string }>(rows: T[], row: T, targetType: string): Result {
  return {
    row,
    status: 201,
    targetType,
    fields: Object.keys(row),
    apply: () => {
      rows.push(row);
    },
  };
}

export function update<T extends { id: string }>(
  rows: T[],
  old: T,
  row: T,
  targetType: string,
  fields: string[],
): Result {
  return {
    row,
    status: 200,
    targetType,
    fields,
    apply: () => {
      rows[rows.indexOf(old)] = row;
    },
  };
}

const APPROVE = "m68.logbook.approve";

function scoped(viewer: Viewer, id: string | undefined) {
  const row = tenantRow(mockDb.internships, viewer.tenantId, id);
  if (!viewer.permissions.has(MANAGE) && !mentoredIds(viewer).has(row.id))
    throw new ApiFailure("not_found");
  return row;
}

function entryScope(viewer: Viewer, id: string | undefined) {
  const row = tenantRow(mockDb.logbookEntries, viewer.tenantId, id);
  scoped(viewer, row.internshipId);
  return row;
}

function summaryScope(viewer: Viewer, id: string | undefined) {
  const row = tenantRow(mockDb.logbookSummaries, viewer.tenantId, id);
  scoped(viewer, row.internshipId);
  return row;
}

function references(row: Internship) {
  tenantRow(mockDb.learners, row.tenantId, row.learnerId);
  if (row.recruiterId !== null) tenantRow(mockDb.recruiters, row.tenantId, row.recruiterId);
  const mentor = tenantRow(mockDb.roleProfiles, row.tenantId, row.mentorStaffProfileId);
  const today = tenantDate(row.tenantId);
  if (
    mentor.kind !== "staff" ||
    mentor.status !== "active" ||
    mentor.effectiveFrom > today ||
    (mentor.effectiveTo !== null && mentor.effectiveTo < today)
  )
    throw new ApiFailure("conflict");
}

export const m68WriteHandlers = [
  writeM68("post", "/internships", MANAGE, (ctx) => {
    const body = input(InternshipInputSchema, ctx.raw);
    const row = input(InternshipSchema, {
      ...body,
      id: newId("internship"),
      tenantId: ctx.tenantId,
      status: "planned",
      terminatedReason: null,
      createdAt: ctx.now,
      updatedAt: ctx.now,
    });
    references(row);
    return create(mockDb.internships, row, "internship");
  }),
  writeM68(
    "patch",
    "/internships/:id",
    MANAGE,
    (ctx) => {
      const old = scoped(ctx.viewer, ctx.id);
      const body = input(InternshipPatchSchema, ctx.raw);
      if (old.status !== "planned" && old.status !== "active") throw new ApiFailure("conflict");
      if (
        body.status !== undefined &&
        body.status !== "terminated" &&
        !(old.status === "planned" && body.status === "active") &&
        !(old.status === "active" && body.status === "completed")
      )
        throw new ApiFailure("conflict");
      const row = input(InternshipSchema, { ...old, ...body, updatedAt: ctx.now });
      references(row);
      return update(mockDb.internships, old, row, "internship", [
        ...Object.keys(body),
        "updatedAt",
      ]);
    },
    false,
    scoped,
  ),
  writeM68(
    "post",
    "/logbook-entries/:id/approve",
    APPROVE,
    (ctx) => {
      const old = entryScope(ctx.viewer, ctx.id);
      if (old.status !== "submitted") throw new ApiFailure("conflict");
      const row = input(LogbookEntrySchema, {
        ...old,
        status: "approved",
        approvedAt: ctx.now,
        supervisorComment: null,
        updatedAt: ctx.now,
      });
      return update(mockDb.logbookEntries, old, row, "logbookEntry", [
        "status",
        "approvedAt",
        "supervisorComment",
        "updatedAt",
      ]);
    },
    false,
    entryScope,
  ),
  writeM68(
    "post",
    "/logbook-entries/:id/return",
    APPROVE,
    (ctx) => {
      const old = entryScope(ctx.viewer, ctx.id);
      const body = input(LogbookReturnInputSchema, ctx.raw);
      if (old.status !== "submitted") throw new ApiFailure("conflict");
      const row = input(LogbookEntrySchema, {
        ...old,
        ...body,
        status: "returned",
        updatedAt: ctx.now,
      });
      return update(mockDb.logbookEntries, old, row, "logbookEntry", [
        "status",
        "supervisorComment",
        "updatedAt",
      ]);
    },
    false,
    entryScope,
  ),
  writeM68(
    "post",
    "/internships/:id/employer-reviews",
    READ,
    (ctx) => {
      const internship = scoped(ctx.viewer, ctx.id);
      const body = input(EmployerReviewInputSchema, ctx.raw);
      if (internship.status !== "active" && internship.status !== "completed")
        throw new ApiFailure("conflict");
      if (
        mockDb.employerReviews.some(
          (r) =>
            r.tenantId === ctx.tenantId &&
            r.internshipId === internship.id &&
            r.stage === body.stage,
        )
      )
        throw new ApiFailure("conflict");
      return create(
        mockDb.employerReviews,
        input(EmployerReviewSchema, {
          ...body,
          id: newId("employer-review"),
          tenantId: ctx.tenantId,
          internshipId: internship.id,
          submittedVia: "mentor_entry",
          submittedAt: ctx.now,
        }),
        "employerReview",
      );
    },
    false,
    scoped,
  ),
  writeM68(
    "post",
    "/logbook-summaries/:id/decide",
    APPROVE,
    (ctx) => {
      const old = summaryScope(ctx.viewer, ctx.id);
      const body = input(LogbookSummaryDecisionInputSchema, ctx.raw);
      if (old.decision !== "pending") throw new ApiFailure("conflict");
      const row = input(LogbookSummarySchema, {
        ...old,
        ...body,
        decidedByStaffProfileId: ctx.staffId,
        decidedAt: ctx.now,
      });
      return update(mockDb.logbookSummaries, old, row, "logbookSummary", [
        ...Object.keys(body),
        "decidedByStaffProfileId",
        "decidedAt",
      ]);
    },
    false,
    summaryScope,
  ),
];
