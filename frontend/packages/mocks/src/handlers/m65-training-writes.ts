import {
  TrainingSessionInputSchema,
  TrainingSessionSchema,
  TrainingAttendanceInputSchema,
  TrainingAttendanceSchema,
  FitnessRecordInputSchema,
  FitnessRecordSchema,
} from "@nexus/contracts";
import { coachedTeamIds } from "./m65";
import type { ZodType } from "zod";
import { ApiFailure, apiError, tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";
import { found } from "./route";
import { appendAudit, json, newId, writeRoute } from "./write";

export const MANAGE = "m65.sports.manage";
const READ = "m65.sports.read";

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

export function writeM65(
  method: "post" | "patch",
  path: string,
  permission: string,
  action: (ctx: Context) => Result | Response,
  attendance = false,
) {
  return writeRoute(
    method,
    path,
    { module: "M65", permission: permission === READ ? null : permission },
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
      if (!staff) throw new ApiFailure("forbidden");
      const key = request.headers.get("Idempotency-Key")?.trim();
      if (!attendance && !key)
        return apiError(422, "invalid_request", [
          { path: "Idempotency-Key", message: "Invalid field" },
        ]);
      const replay = attendance
        ? null
        : JSON.stringify([tenantId, userId, method, url.pathname, key]);
      const raw: unknown = await request.json().catch(() => undefined);
      let state = states.get(mockDb.sportTeams);
      if (!state) {
        state = { rows: new Map(), pending: new Map() };
        states.set(mockDb.sportTeams, state);
      }
      const { rows, pending } = state;
      const write = (pending.get(tenantId) ?? Promise.resolve()).then(async () => {
        const cached = replay === null ? undefined : rows.get(replay);
        if (cached) {
          if (permission === READ && !viewer.permissions.has(MANAGE)) {
            const session = tenantRow(mockDb.trainingSessions, tenantId, cached.id);
            if (!coachedTeamIds(viewer).has(session.teamId)) throw new ApiFailure("not_found");
          }
          return json(cached);
        }
        const result = action({
          viewer,
          tenantId,
          staffId: staff.id,
          id: params["id"],
          raw,
          now: new Date().toISOString(),
        });
        if (result instanceof Response) return result;
        result.apply();
        await appendAudit(viewer, {
          module: "M65",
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

function scopedTeam(ctx: Context, id: string) {
  const team = tenantRow(mockDb.sportTeams, ctx.tenantId, id);
  if (!ctx.viewer.permissions.has(MANAGE) && !coachedTeamIds(ctx.viewer).has(id))
    throw new ApiFailure("not_found");
  return team;
}

export const m65TrainingWriteHandlers = [
  writeM65("post", "/training-sessions", READ, (ctx) => {
    const body = input(TrainingSessionInputSchema, ctx.raw);
    scopedTeam(ctx, body.teamId);
    return create(
      mockDb.trainingSessions,
      input(TrainingSessionSchema, {
        ...body,
        id: newId("training-session"),
        tenantId: ctx.tenantId,
        coachStaffProfileId: ctx.staffId,
      }),
      "trainingSession",
    );
  }),
  writeM65(
    "post",
    "/training-attendance",
    READ,
    (ctx) => {
      const body = input(TrainingAttendanceInputSchema, ctx.raw);
      const session = tenantRow(mockDb.trainingSessions, ctx.tenantId, body.sessionId);
      const team = scopedTeam(ctx, session.teamId);
      const existing = mockDb.trainingAttendance.find(
        (row) => row.tenantId === ctx.tenantId && row.clientId === body.clientId,
      );
      if (existing) {
        const original = tenantRow(mockDb.trainingSessions, ctx.tenantId, existing.sessionId);
        scopedTeam(ctx, original.teamId);
        if (existing.deviceId !== body.deviceId) throw new ApiFailure("conflict");
        return json(input(TrainingAttendanceSchema, existing));
      }
      tenantRow(mockDb.learners, ctx.tenantId, body.learnerId);
      if (!team.squad.some((member) => member.learnerId === body.learnerId))
        throw new ApiFailure("conflict");
      if (Date.parse(body.at) > Date.parse(ctx.now) + 300000)
        throw apiError(422, "invalid_request", [{ path: "at", message: "Invalid field" }]);
      return create(
        mockDb.trainingAttendance,
        input(TrainingAttendanceSchema, {
          ...body,
          id: newId("training-attendance"),
          tenantId: ctx.tenantId,
          recordedByStaffProfileId: ctx.staffId,
        }),
        "trainingAttendance",
      );
    },
    true,
  ),
  writeM65("post", "/fitness-records", "m65.fitness.record", (ctx) => {
    const body = input(FitnessRecordInputSchema, ctx.raw);
    tenantRow(mockDb.learners, ctx.tenantId, body.learnerId);
    if (body.testedOn > tenantDate(ctx.tenantId, new Date(ctx.now)))
      throw apiError(422, "invalid_request", [{ path: "testedOn", message: "Invalid field" }]);
    return create(
      mockDb.fitnessRecords,
      input(FitnessRecordSchema, {
        ...body,
        id: newId("fitness-record"),
        tenantId: ctx.tenantId,
        recordedByStaffProfileId: ctx.staffId,
        createdAt: ctx.now,
      }),
      "fitnessRecord",
    );
  }),
];
