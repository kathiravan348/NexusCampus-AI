import {
  AllocationDecisionSchema,
  AllocationSuggestionSchema,
  BedAllocationSchema,
  HostelBlockSchema,
  HostelRoomSchema,
  IdSchema,
  IsoDateSchema,
  MessSubscriptionSchema,
  OutPassSchema,
  OutPassStatusSchema,
  RollCallKindSchema,
  RollCallMarkSchema,
  RollCallSchema,
  pageSchema,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";
import { ownLearnerIds } from "./m37";
import { found, get, list, sorted, newest } from "./route";

const READ = { module: "M53", permission: "m53.hostel.read" } as const;
const MANAGE = { module: "M53", permission: "m53.hostel.manage" } as const;
const RECORD = "m53.rollcall.record";
const APPROVE = "m53.outpass.approve";
const ROLL_CALL_READ = { module: "M53", permission: [MANAGE.permission, RECORD] } as const;
const FAMILY_READ = {
  module: "M53",
  permission: [READ.permission, "m53.outpass.request", APPROVE],
} as const;

const canManage = (viewer: Viewer) => viewer.permissions.has(MANAGE.permission);

export function wardenBlockIds(viewer: Viewer): Set<string> {
  if (!viewer.permissions.has(RECORD)) return new Set();
  const today = tenantDate(viewer.tenantId);
  const staff = ofTenant(mockDb.roleProfiles, viewer.tenantId).find(
    (row) =>
      row.personId === viewer.personId &&
      row.kind === "staff" &&
      row.status === "active" &&
      row.effectiveFrom <= today &&
      (row.effectiveTo === null || row.effectiveTo >= today),
  );
  if (!staff) return new Set();
  return new Set(
    ofTenant(mockDb.hostelBlocks, viewer.tenantId)
      .filter((row) => row.wardenStaffProfileIds.includes(staff.id))
      .map((row) => row.id),
  );
}

function roomsInBlocks(tenantId: string, blocks: ReadonlySet<string>): Set<string> {
  return new Set(
    ofTenant(mockDb.hostelRooms, tenantId)
      .filter((row) => blocks.has(row.blockId))
      .map((row) => row.id),
  );
}

function scopedAllocations(viewer: Viewer) {
  const rows = ofTenant(mockDb.bedAllocations, viewer.tenantId);
  if (canManage(viewer)) return rows;
  const rooms = roomsInBlocks(viewer.tenantId, wardenBlockIds(viewer));
  const own = ownLearnerIds(viewer);
  return rows.filter((row) => rooms.has(row.roomId) || own.has(row.learnerId));
}

function scopedRollCalls(viewer: Viewer) {
  const rows = ofTenant(mockDb.rollCalls, viewer.tenantId);
  if (canManage(viewer)) return rows;
  const blocks = wardenBlockIds(viewer);
  return rows.filter((row) => blocks.has(row.blockId));
}

function scopedOutPasses(viewer: Viewer) {
  const rows = ofTenant(mockDb.outPasses, viewer.tenantId);
  if (canManage(viewer) || viewer.permissions.has(APPROVE)) return rows;
  const blocks = wardenBlockIds(viewer);
  if (!blocks.size) {
    const own = ownLearnerIds(viewer);
    return rows.filter((row) => own.has(row.learnerId));
  }
  const rooms = roomsInBlocks(viewer.tenantId, blocks);
  const learners = new Set(
    ofTenant(mockDb.bedAllocations, viewer.tenantId)
      .filter((row) => row.status === "active" && rooms.has(row.roomId))
      .map((row) => row.learnerId),
  );
  return rows.filter((row) => learners.has(row.learnerId));
}

function scopedMessSubscriptions(viewer: Viewer) {
  const rows = ofTenant(mockDb.messSubscriptions, viewer.tenantId);
  if (canManage(viewer)) return rows;
  const blocks = wardenBlockIds(viewer);
  if (blocks.size) return rows.filter((row) => blocks.has(row.blockId));
  const own = ownLearnerIds(viewer);
  return rows.filter((row) => own.has(row.learnerId));
}

function invalidFilter(path: string): never {
  throw new ApiFailure("invalid_request", [{ path, message: "Invalid filter value" }]);
}

function filterValue<T>(
  url: URL,
  key: string,
  schema: { safeParse(value: unknown): { success: true; data: T } | { success: false } },
): T | null {
  const value = url.searchParams.get(key)?.trim() ?? null;
  if (value === null) return null;
  const parsed = schema.safeParse(value);
  if (!parsed.success) invalidFilter(key);
  return parsed.data;
}

function activeFilter(url: URL): boolean | null {
  const value = url.searchParams.get("active")?.trim() ?? null;
  if (value === null) return null;
  if (value !== "true" && value !== "false") invalidFilter("active");
  return value === "true";
}

const newestFirst =
  <T>(time: (row: T) => string) =>
  (a: T, b: T) =>
    Date.parse(time(b)) - Date.parse(time(a));

export const m53Handlers = [
  get("/hostel-blocks", READ, (ctx) => {
    const campusId = filterValue(ctx.url, "campusId", IdSchema);
    const active = activeFilter(ctx.url);
    const manage = canManage(ctx.viewer);
    const rows = ofTenant(mockDb.hostelBlocks, ctx.viewer.tenantId)
      .filter(
        (row) =>
          (manage || row.active) &&
          (campusId === null || row.campusId === campusId) &&
          (active === null || row.active === active),
      )
      .sort((a, b) => a.name.localeCompare(b.name));
    return list(ctx, rows, pageSchema(HostelBlockSchema));
  }),
  get("/hostel-rooms", READ, (ctx) => {
    const blockId = filterValue(ctx.url, "blockId", IdSchema);
    const active = activeFilter(ctx.url);
    const manage = canManage(ctx.viewer);
    const rows = ofTenant(mockDb.hostelRooms, ctx.viewer.tenantId)
      .filter(
        (row) =>
          (manage || row.active) &&
          (blockId === null || row.blockId === blockId) &&
          (active === null || row.active === active),
      )
      .sort((a, b) => a.number.localeCompare(b.number));
    return list(ctx, rows, pageSchema(HostelRoomSchema));
  }),
  get("/bed-allocations", READ, (ctx) => {
    const roomId = filterValue(ctx.url, "roomId", IdSchema);
    const learnerId = filterValue(ctx.url, "learnerId", IdSchema);
    const status = filterValue(ctx.url, "status", BedAllocationSchema.shape.status);
    const rows = scopedAllocations(ctx.viewer)
      .filter(
        (row) =>
          (roomId === null || row.roomId === roomId) &&
          (learnerId === null || row.learnerId === learnerId) &&
          (status === null || row.status === status),
      )
      .sort((a, b) => b.fromDate.localeCompare(a.fromDate));
    return list(ctx, rows, pageSchema(BedAllocationSchema));
  }),
  get("/roll-calls", ROLL_CALL_READ, (ctx) => {
    const blockId = filterValue(ctx.url, "blockId", IdSchema);
    const kind = filterValue(ctx.url, "kind", RollCallKindSchema);
    const date = filterValue(ctx.url, "date", IsoDateSchema);
    const rows = scopedRollCalls(ctx.viewer)
      .filter(
        (row) =>
          (blockId === null || row.blockId === blockId) &&
          (kind === null || row.kind === kind) &&
          (date === null || tenantDate(ctx.viewer.tenantId, row.takenAt) === date),
      )
      .sort(newestFirst((row) => row.takenAt));
    return list(ctx, rows, pageSchema(RollCallSchema));
  }),
  get("/roll-calls/:id/marks", ROLL_CALL_READ, (ctx) => {
    const call = found(scopedRollCalls(ctx.viewer).find((row) => row.id === ctx.params["id"]));
    const rows = ofTenant(mockDb.rollCallMarks, ctx.viewer.tenantId)
      .filter((row) => row.rollCallId === call.id)
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    return list(ctx, rows, pageSchema(RollCallMarkSchema));
  }),
  get("/out-passes", FAMILY_READ, (ctx) => {
    const learnerId = filterValue(ctx.url, "learnerId", IdSchema);
    const status = filterValue(ctx.url, "status", OutPassStatusSchema);
    const rows = scopedOutPasses(ctx.viewer)
      .filter(
        (row) =>
          (learnerId === null || row.learnerId === learnerId) &&
          (status === null || row.status === status),
      )
      .sort(newestFirst((row) => row.leaveAt));
    return list(ctx, rows, pageSchema(OutPassSchema));
  }),
  get("/mess-subscriptions", FAMILY_READ, (ctx) => {
    const blockId = filterValue(ctx.url, "blockId", IdSchema);
    const learnerId = filterValue(ctx.url, "learnerId", IdSchema);
    const rows = scopedMessSubscriptions(ctx.viewer).filter(
      (row) =>
        (blockId === null || row.blockId === blockId) &&
        (learnerId === null || row.learnerId === learnerId),
    );
    return list(
      ctx,
      sorted(
        rows,
        newest((row) => row.fromDate),
      ),
      pageSchema(MessSubscriptionSchema),
    );
  }),
  get("/allocation-suggestions", MANAGE, (ctx) => {
    const blockId = filterValue(ctx.url, "blockId", IdSchema);
    const decision = filterValue(ctx.url, "decision", AllocationDecisionSchema);
    const rows = ofTenant(mockDb.allocationSuggestions, ctx.viewer.tenantId)
      .filter(
        (row) =>
          (blockId === null || row.blockId === blockId) &&
          (decision === null || row.decision === decision),
      )
      .sort(newestFirst((row) => row.createdAt));
    return list(ctx, rows, pageSchema(AllocationSuggestionSchema));
  }),
];
