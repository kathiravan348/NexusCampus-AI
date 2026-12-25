import {
  PositionInputSchema,
  PositionSchema,
  StaffEmploymentSchema,
  StaffRecordInputSchema,
  StaffRecordUpdateSchema,
  type Position,
  type RoleProfile,
  type StaffEmployment,
  type StaffRecordInput,
  type StaffRecordUpdate,
} from "@nexus/contracts";
import { HttpResponse, http, type JsonBodyType } from "msw";
import { ApiFailure, apiError, ofTenant, tenantDate } from "../context";
import { mockDb } from "../db";
import { allowedAt } from "./m02Granting";
import {
  INVALID_FIELD,
  STAFF_MANAGE,
  invalidBody,
  managedStaff,
  refreshFilled,
  replaceRow,
  replaysFor,
  writeM47,
  type WriteContext,
} from "./m47-staff-writes";
import { API_BASE, found } from "./route";
import { newId } from "./write";

/* Create and edit staff records and positions (NEX-790): the same answers as `m47/records.py`. */

const conflict = (path?: string): never => {
  throw new ApiFailure("conflict", path ? [{ path, message: INVALID_FIELD }] : undefined);
};
const invalid = (path: string) =>
  apiError(422, "invalid_request", [{ path, message: INVALID_FIELD }]);

const staffOf = (ctx: WriteContext) => ofTenant(mockDb.staffEmployments, ctx.viewer.tenantId);
/** People in the position, those still starting included. */
const occupied = (positionId: string, ownId?: string) =>
  mockDb.staffEmployments.filter(
    (row) => row.positionId === positionId && row.status !== "left" && row.id !== ownId,
  ).length;

function answer(table: object, key: string, row: JsonBodyType, status: number): Response {
  replaysFor(table).set(key, row);
  return HttpResponse.json(row, { status });
}

function savePosition(ctx: WriteContext, id?: unknown): Response {
  const { viewer } = ctx;
  let old: Position | undefined;
  if (id !== undefined) {
    old = found(ofTenant(mockDb.positions, viewer.tenantId).find((row) => row.id === id));
    if (!allowedAt(viewer, STAFF_MANAGE, old.institutionId, old.campusId)) {
      throw new ApiFailure("not_found");
    }
  }
  const key = ctx.key();
  const cached = replaysFor(mockDb.positions).get(key);
  if (cached !== undefined) return HttpResponse.json(cached, { status: old ? 200 : 201 });
  const parsed = PositionInputSchema.safeParse(ctx.raw);
  if (!parsed.success) return invalidBody(parsed.error);
  const input = parsed.data;
  if (old && old.institutionId !== input.institutionId) return invalid("institutionId");
  if (old?.status === "closed") conflict();
  const campus = mockDb.campuses.find((row) => row.id === input.campusId);
  if (input.campusId !== null && campus?.institutionId !== input.institutionId) {
    return invalid("campusId");
  }
  if (!allowedAt(viewer, STAFF_MANAGE, input.institutionId, input.campusId)) {
    return invalid("institutionId");
  }
  const taken = ofTenant(mockDb.positions, viewer.tenantId).some(
    (row) =>
      row.id !== old?.id &&
      row.institutionId === input.institutionId &&
      row.code.toLowerCase() === input.code.toLowerCase(),
  );
  if (taken) conflict("code");
  if (old && input.headcount < Math.max(old.filledCount, occupied(old.id))) conflict("headcount");
  const at = ctx.now.toISOString();
  const row = PositionSchema.parse({
    ...input,
    id: old?.id ?? newId("pos"),
    tenantId: viewer.tenantId,
    filledCount: old?.filledCount ?? 0,
    status: old?.status ?? "open",
    createdAt: old?.createdAt ?? at,
    updatedAt: old && old.createdAt > at ? old.createdAt : at,
  });
  if (old) replaceRow(mockDb.positions, row);
  else mockDb.positions.push(row);
  return answer(mockDb.positions, key, row, old ? 200 : 201);
}

/** A current staff member who does not, over any number of steps, report to this person. */
function managerFits(ctx: WriteContext, manager: string, profileId: string): boolean {
  const { tenantId } = ctx.viewer;
  const today = tenantDate(tenantId, ctx.now);
  const current = ofTenant(mockDb.roleProfiles, tenantId).some(
    (row) =>
      row.id === manager &&
      row.kind === "staff" &&
      row.status === "active" &&
      (row.effectiveTo === null || row.effectiveTo >= today),
  );
  const seen = new Set<string>();
  let above: string | null | undefined = manager;
  while (above && !seen.has(above)) {
    if (above === profileId) return false;
    seen.add(above);
    above = staffOf(ctx).find(
      (row) => row.staffProfileId === above && row.status !== "left",
    )?.lineManagerStaffProfileId;
  }
  return current && !above;
}

function checkRecord(
  ctx: WriteContext,
  input: StaffRecordInput | StaffRecordUpdate,
  profile: RoleProfile,
  old?: StaffEmployment,
): Response | null {
  const { positionId, lineManagerStaffProfileId: manager } = input;
  if (positionId !== null && positionId !== old?.positionId) {
    const position = ofTenant(mockDb.positions, ctx.viewer.tenantId).find(
      (row) => row.id === positionId && row.institutionId === profile.institutionId,
    );
    if (!position) return invalid("positionId");
    if (position.status !== "open" || occupied(position.id) >= position.headcount) {
      conflict("positionId");
    }
  }
  if (manager !== null && manager !== old?.lineManagerStaffProfileId) {
    if (!managerFits(ctx, manager, profile.id)) return invalid("lineManagerStaffProfileId");
  }
  const taken = staffOf(ctx).some(
    (row) => row.employeeNumber === input.employeeNumber && row.id !== old?.id,
  );
  if (taken) conflict("employeeNumber");
  return null;
}

export function createRecord(ctx: WriteContext): Response {
  const key = ctx.key();
  const cached = replaysFor(mockDb.staffEmployments).get(key);
  if (cached !== undefined) return HttpResponse.json(cached, { status: 201 });
  const parsed = StaffRecordInputSchema.safeParse(ctx.raw);
  if (!parsed.success) return invalidBody(parsed.error);
  const input = parsed.data;
  const profile = managedStaff(ctx.viewer, input.staffProfileId);
  const today = tenantDate(ctx.viewer.tenantId, ctx.now);
  if (!profile || (profile.effectiveTo !== null && profile.effectiveTo < today)) {
    return invalid("staffProfileId");
  }
  if (staffOf(ctx).some((row) => row.staffProfileId === profile.id)) conflict("staffProfileId");
  const refused = checkRecord(ctx, input, profile);
  if (refused) return refused;
  const at = ctx.now.toISOString();
  const row = StaffEmploymentSchema.parse({
    ...input,
    id: newId("emp"),
    tenantId: ctx.viewer.tenantId,
    leftReason: null,
    bankAccountLast4: null,
    taxIdLast4: null,
    createdAt: at,
    updatedAt: at,
  });
  mockDb.staffEmployments.push(row);
  refreshFilled(row.positionId);
  return answer(mockDb.staffEmployments, key, row, 201);
}

function updateRecord(ctx: WriteContext, id: unknown): Response {
  const old = found(staffOf(ctx).find((row) => row.id === id));
  const profile = found(managedStaff(ctx.viewer, old.staffProfileId));
  const key = ctx.key();
  const cached = replaysFor(mockDb.staffEmployments).get(key);
  if (cached !== undefined) return HttpResponse.json(cached);
  const parsed = StaffRecordUpdateSchema.safeParse(ctx.raw);
  if (!parsed.success) return invalidBody(parsed.error);
  const { campusId, ...input } = parsed.data;
  if (input.lineManagerStaffProfileId === profile.id) return invalid("lineManagerStaffProfileId");
  if (old.status === "left") conflict();
  if (campusId !== profile.campusId) {
    const campus = mockDb.campuses.find((row) => row.id === campusId);
    if (
      (campusId !== null && campus?.institutionId !== profile.institutionId) ||
      !allowedAt(ctx.viewer, STAFF_MANAGE, profile.institutionId, campusId)
    ) {
      return invalid("campusId");
    }
  }
  const refused = checkRecord(ctx, parsed.data, profile, old);
  if (refused) return refused;
  const row = StaffEmploymentSchema.parse({ ...old, ...input, updatedAt: ctx.now.toISOString() });
  replaceRow(mockDb.staffEmployments, row);
  replaceRow(mockDb.roleProfiles, { ...profile, campusId });
  refreshFilled(old.positionId, row.positionId);
  return answer(mockDb.staffEmployments, key, row, 200);
}

export const m47RecordHandlers = [
  http.post(`*${API_BASE}/positions`, ({ request }) =>
    writeM47(request, STAFF_MANAGE, (ctx) => savePosition(ctx)),
  ),
  http.put(`*${API_BASE}/positions/:id`, ({ request, params }) =>
    writeM47(request, STAFF_MANAGE, (ctx) => savePosition(ctx, params["id"])),
  ),
  http.post(`*${API_BASE}/staff-employments`, ({ request }) =>
    writeM47(request, STAFF_MANAGE, createRecord),
  ),
  http.put(`*${API_BASE}/staff-employments/:id`, ({ request, params }) =>
    writeM47(request, STAFF_MANAGE, (ctx) => updateRecord(ctx, params["id"])),
  ),
];
