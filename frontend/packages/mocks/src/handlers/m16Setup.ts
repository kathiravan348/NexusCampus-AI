import {
  RoomInputSchema,
  RoomSchema,
  BellScheduleInputSchema,
  BellScheduleSchema,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, type Viewer } from "../context";
import { mockDb as db } from "../db";
import { allowedAt } from "./m02Granting";
import { writeRoute, readBody, newId, appendAudit, json } from "./write";
const guard = { module: "M16", permission: "m16.timetable.manage" } as const;
function scope(v: Viewer, id: string, campus: string | null) {
  if (!allowedAt(v, guard.permission, id, campus)) throw new ApiFailure("not_found");
  if (
    campus &&
    !ofTenant(db.campuses, v.tenantId).some((c) => c.id === campus && c.institutionId === id)
  )
    throw new ApiFailure("invalid_request");
  const now = new Date().toISOString();
  return { tenantId: v.tenantId, createdAt: now, updatedAt: now };
}
export const setupHandlers = [
  writeRoute("post", "/rooms", guard, async ({ viewer, request }) => {
    const input = await readBody(request, RoomInputSchema);
    const row = RoomSchema.parse({
      ...scope(viewer, input.institutionId, input.campusId),
      ...input,
      id: newId("rom"),
      active: true,
    });
    if (
      ofTenant(db.rooms, viewer.tenantId).some(
        (r) =>
          r.institutionId === input.institutionId &&
          r.code.toLowerCase() === input.code.toLowerCase(),
      )
    )
      throw new ApiFailure("conflict");
    await appendAudit(viewer, {
      module: "M16",
      action: "m16.room.created",
      targetType: "room",
      targetId: row.id,
      fields: Object.keys(input),
    });
    db.rooms.push(row);
    return json(row, 201);
  }),
  writeRoute("post", "/bell-schedules", guard, async ({ viewer, request }) => {
    const input = await readBody(request, BellScheduleInputSchema);
    const row = BellScheduleSchema.parse({
      ...scope(viewer, input.institutionId, null),
      ...input,
      id: newId("bel"),
    });
    if (
      ofTenant(db.bellSchedules, viewer.tenantId).some(
        (r) =>
          r.institutionId === input.institutionId &&
          r.name.toLowerCase() === input.name.toLowerCase(),
      )
    )
      throw new ApiFailure("conflict");
    await appendAudit(viewer, {
      module: "M16",
      action: "m16.bellSchedule.created",
      targetType: "bellSchedule",
      targetId: row.id,
      fields: Object.keys(input),
    });
    db.bellSchedules.push(row);
    return json(row, 201);
  }),
];
