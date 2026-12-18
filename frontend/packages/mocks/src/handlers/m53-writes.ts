import {
  AllocationSuggestionDecisionInputSchema,
  AllocationSuggestionSchema,
  BedAllocationEndInputSchema,
  BedAllocationInputSchema,
  BedAllocationSchema,
  HostelBlockInputSchema,
  HostelBlockSchema,
  HostelRoomInputSchema,
  HostelRoomSchema,
  MessSubscriptionInputSchema,
  MessSubscriptionSchema,
  OutPassSchema,
} from "@nexus/contracts";
import type { ZodType } from "zod";
import { ApiFailure, apiError, tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";
import { ownLearnerIds } from "./m37";
import { found } from "./route";
import { appendAudit, json, newId, writeRoute } from "./write";

export const MANAGE = "m53.hostel.manage";
export interface Context {
  viewer: Viewer;
  tenantId: string;
  staffId: string | undefined;
  id: string | undefined;
  raw: unknown;
  now: string;
  today: string;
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
  if (!parsed.success)
    throw apiError(
      422,
      "invalid_request",
      parsed.error.issues.map(({ path }) => ({
        path: path.join(".") || "body",
        message: "Invalid field",
      })),
    );
  return parsed.data;
}

export function tenantRow<T extends { tenantId: string; id: string }>(
  rows: readonly T[],
  tenantId: string,
  id: string | null | undefined,
): T {
  return found(rows.find((row) => row.tenantId === tenantId && row.id === id));
}

export function activeProfile(
  tenantId: string,
  today: string,
  profile: (typeof mockDb.roleProfiles)[number],
) {
  return (
    profile.tenantId === tenantId &&
    profile.status === "active" &&
    profile.effectiveFrom <= today &&
    (profile.effectiveTo === null || profile.effectiveTo >= today)
  );
}

export function writeM53(
  method: "post" | "patch",
  path: string,
  permission: string,
  action: (ctx: Context) => Result | Response,
  offline = false,
) {
  const roll = permission === "m53.rollcall.record";
  const family = permission === "m53.outpass.request";
  return writeRoute(
    method,
    path,
    { module: "M53", permission: roll ? null : permission },
    async (ctx) => {
      const { viewer, request, url, params } = ctx;
      const { tenantId, userId, personId } = viewer;
      const used = roll && viewer.permissions.has(MANAGE) ? MANAGE : permission;
      if (!viewer.permissions.has(used)) throw new ApiFailure("forbidden");
      const now = new Date().toISOString();
      const today = tenantDate(tenantId, new Date(now));
      const staff = mockDb.roleProfiles.find(
        (row) =>
          activeProfile(tenantId, today, row) && row.personId === personId && row.kind === "staff",
      );
      if (!family && !staff) throw new ApiFailure("forbidden");
      if (family) {
        const profiles = mockDb.roleProfiles.filter(
          (row) => activeProfile(tenantId, today, row) && row.personId === personId,
        );
        const isGuardian = profiles.some((row) => row.kind === "guardian");
        const isLearner = profiles.some((row) => row.kind === "learner");
        const isManager = staff && viewer.permissions.has(MANAGE);
        if (
          path.endsWith("/guardian-approve") ? !isGuardian : !isGuardian && !isLearner && !isManager
        )
          throw new ApiFailure("not_found");
      }
      const key = request.headers.get("Idempotency-Key")?.trim();
      if (!offline && !key)
        return apiError(422, "invalid_request", [
          { path: "Idempotency-Key", message: "Invalid field" },
        ]);
      const replay = offline ? null : JSON.stringify([tenantId, userId, method, url.pathname, key]);
      const raw: unknown = await request.json().catch(() => undefined);
      let state = states.get(mockDb.hostelBlocks);
      if (!state) {
        state = { rows: new Map(), pending: new Map() };
        states.set(mockDb.hostelBlocks, state);
      }
      const { rows, pending } = state;
      const write = (pending.get(tenantId) ?? Promise.resolve()).then(async () => {
        const cached = replay === null ? undefined : rows.get(replay);
        if (cached) {
          if (family) {
            const pass = input(OutPassSchema, cached);
            const manager = staff && viewer.permissions.has(MANAGE);
            if (
              (path.endsWith("/guardian-approve") || !manager) &&
              !ownLearnerIds(viewer).has(pass.learnerId)
            )
              throw new ApiFailure("not_found");
          }
          return json(cached);
        }
        const result = action({
          viewer,
          tenantId,
          staffId: staff?.id,
          id: params["id"],
          raw,
          now,
          today,
        });
        if (result instanceof Response) return result;
        await appendAudit(viewer, {
          module: "M53",
          action: used,
          targetType: result.targetType,
          targetId: result.row.id,
          fields: result.fields.filter((field) => field !== "reason"),
        });
        result.apply();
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

function block(ctx: Context) {
  const body = input(HostelBlockInputSchema, ctx.raw);
  tenantRow(mockDb.campuses, ctx.tenantId, body.campusId);
  for (const id of body.wardenStaffProfileIds) {
    const staff = tenantRow(mockDb.roleProfiles, ctx.tenantId, id);
    if (staff.kind !== "staff" || !activeProfile(ctx.tenantId, ctx.today, staff))
      throw new ApiFailure("not_found");
  }
  const old =
    ctx.id === undefined ? undefined : tenantRow(mockDb.hostelBlocks, ctx.tenantId, ctx.id);
  const row = input(HostelBlockSchema, {
    ...body,
    id: old?.id ?? newId("hostel-block"),
    tenantId: ctx.tenantId,
  });
  return old
    ? update(mockDb.hostelBlocks, old, row, "hostelBlock", Object.keys(body))
    : create(mockDb.hostelBlocks, row, "hostelBlock");
}

function room(ctx: Context) {
  const body = input(HostelRoomInputSchema, ctx.raw);
  tenantRow(mockDb.hostelBlocks, ctx.tenantId, body.blockId);
  const old =
    ctx.id === undefined ? undefined : tenantRow(mockDb.hostelRooms, ctx.tenantId, ctx.id);
  if (
    mockDb.hostelRooms.some(
      (r) =>
        r.tenantId === ctx.tenantId &&
        r.blockId === body.blockId &&
        r.number === body.number &&
        r.id !== old?.id,
    )
  )
    throw new ApiFailure("conflict");
  if (
    old &&
    mockDb.bedAllocations.some(
      (a) =>
        a.tenantId === ctx.tenantId &&
        a.roomId === old.id &&
        a.status === "active" &&
        a.bedNumber > body.beds,
    )
  )
    throw new ApiFailure("conflict");
  const row = input(HostelRoomSchema, {
    ...body,
    id: old?.id ?? newId("hostel-room"),
    tenantId: ctx.tenantId,
  });
  return old
    ? update(mockDb.hostelRooms, old, row, "hostelRoom", Object.keys(body))
    : create(mockDb.hostelRooms, row, "hostelRoom");
}

function allocate(ctx: Context) {
  const body = input(BedAllocationInputSchema, ctx.raw);
  const room = tenantRow(mockDb.hostelRooms, ctx.tenantId, body.roomId);
  tenantRow(mockDb.learners, ctx.tenantId, body.learnerId);
  if (!room.active) throw new ApiFailure("conflict");
  if (body.bedNumber > room.beds)
    throw apiError(422, "invalid_request", [{ path: "bedNumber", message: "Invalid field" }]);
  if (
    mockDb.bedAllocations.some(
      (a) =>
        a.tenantId === ctx.tenantId &&
        a.status === "active" &&
        (a.learnerId === body.learnerId ||
          (a.roomId === body.roomId && a.bedNumber === body.bedNumber)),
    )
  )
    throw new ApiFailure("conflict");
  const row = input(BedAllocationSchema, {
    ...body,
    id: newId("bed-allocation"),
    tenantId: ctx.tenantId,
    status: "active",
    endedReason: null,
    allocatedByStaffProfileId: ctx.staffId,
    createdAt: ctx.now,
  });
  return create(mockDb.bedAllocations, row, "bedAllocation");
}

function end(ctx: Context) {
  const old = tenantRow(mockDb.bedAllocations, ctx.tenantId, ctx.id);
  if (old.status !== "active") throw new ApiFailure("conflict");
  const body = input(BedAllocationEndInputSchema, ctx.raw);
  const row = input(BedAllocationSchema, {
    ...old,
    ...body,
    status: "ended",
    toDate: old.toDate ?? ctx.today,
  });
  return update(mockDb.bedAllocations, old, row, "bedAllocation", [
    "status",
    "endedReason",
    "toDate",
  ]);
}

export function allocated(tenantId: string, learnerId: string, blockId: string) {
  return mockDb.bedAllocations.some(
    (a) =>
      a.tenantId === tenantId &&
      a.learnerId === learnerId &&
      a.status === "active" &&
      mockDb.hostelRooms.some(
        (r) => r.tenantId === tenantId && r.id === a.roomId && r.blockId === blockId,
      ),
  );
}

function mess(ctx: Context) {
  const body = input(MessSubscriptionInputSchema, ctx.raw);
  tenantRow(mockDb.learners, ctx.tenantId, body.learnerId);
  tenantRow(mockDb.hostelBlocks, ctx.tenantId, body.blockId);
  if (!allocated(ctx.tenantId, body.learnerId, body.blockId)) throw new ApiFailure("conflict");
  const old =
    ctx.id === undefined ? undefined : tenantRow(mockDb.messSubscriptions, ctx.tenantId, ctx.id);
  const row = input(MessSubscriptionSchema, {
    ...body,
    id: old?.id ?? newId("mess-subscription"),
    tenantId: ctx.tenantId,
  });
  return old
    ? update(mockDb.messSubscriptions, old, row, "messSubscription", Object.keys(body))
    : create(mockDb.messSubscriptions, row, "messSubscription");
}

function decide(ctx: Context) {
  const old = tenantRow(mockDb.allocationSuggestions, ctx.tenantId, ctx.id);
  if (old.decision !== "pending") throw new ApiFailure("conflict");
  const body = input(AllocationSuggestionDecisionInputSchema, ctx.raw);
  const row = input(AllocationSuggestionSchema, {
    ...old,
    ...body,
    decidedAt: ctx.now,
    decidedByStaffProfileId: ctx.staffId,
  });
  return update(mockDb.allocationSuggestions, old, row, "allocationSuggestion", [
    "decision",
    "decidedAt",
    "decidedByStaffProfileId",
  ]);
}

export const m53WriteHandlers = [
  writeM53("post", "/hostel-blocks", MANAGE, block),
  writeM53("patch", "/hostel-blocks/:id", MANAGE, block),
  writeM53("post", "/hostel-rooms", MANAGE, room),
  writeM53("patch", "/hostel-rooms/:id", MANAGE, room),
  writeM53("post", "/bed-allocations", MANAGE, allocate),
  writeM53("post", "/bed-allocations/:id/end", MANAGE, end),
  writeM53("post", "/mess-subscriptions", MANAGE, mess),
  writeM53("patch", "/mess-subscriptions/:id", MANAGE, mess),
  writeM53("post", "/allocation-suggestions/:id/decide", MANAGE, decide),
];
