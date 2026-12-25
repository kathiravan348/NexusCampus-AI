import {
  TimetableDraftsSchema,
  TimetablePrintSchema,
  TimetablePublishSchema,
  type TimetableSlot,
} from "@nexus/contracts";
import { mockDb as db } from "../db";
import { ApiFailure, ofTenant, type Viewer } from "../context";
import { get, ok, found } from "./route";
import { appendAudit, writeRoute, readBody, json } from "./write";
import { allowedAt } from "./m02Granting";
const manage = { module: "M16", permission: "m16.timetable.manage" } as const;
const read = { module: "M16", permission: "m16.timetable.read" } as const;
function group(v: Viewer, id: string) {
  return found(ofTenant(db.classGroups, v.tenantId).find((g) => g.id === id));
}
export function manageGroup(v: Viewer, id: string) {
  const g = group(v, id);
  if (!allowedAt(v, manage.permission, g.institutionId, g.campusId))
    throw new ApiFailure("not_found");
  return g;
}
function classOf(v: Viewer, slot: TimetableSlot) {
  return found(
    ofTenant(db.subjectOfferings, v.tenantId).find((o) => o.id === slot.subjectOfferingId),
  ).classGroupId;
}
export function visible(v: Viewer, slot: TimetableSlot) {
  if (!db.draftSlots.includes(slot.id)) return true;
  if (
    !ofTenant(db.roleProfiles, v.tenantId).some(
      (p) => p.kind === "staff" && p.personId === v.personId && p.status === "active",
    )
  )
    return false;
  const g = group(v, classOf(v, slot));
  return allowedAt(v, manage.permission, g.institutionId, g.campusId);
}
function pending(v: Viewer, id: string) {
  manageGroup(v, id);
  return ofTenant(db.timetableSlots, v.tenantId)
    .filter((s) => db.draftSlots.includes(s.id) && classOf(v, s) === id)
    .map((s) => s.id)
    .sort();
}
const path = "/timetable-publication/:id";
export const publicationHandlers = [
  get(path, manage, ({ viewer, params }) =>
    ok(TimetableDraftsSchema, { ids: pending(viewer, params["id"]!) }),
  ),
  writeRoute("post", path, manage, async ({ viewer, request, params }) => {
    const data = await readBody(request, TimetablePublishSchema);
    const ids = pending(viewer, params["id"]!);
    if (JSON.stringify(ids) !== JSON.stringify([...data.ids].sort()))
      throw new ApiFailure("conflict");
    db.draftSlots = db.draftSlots.filter((id) => !ids.includes(id));
    for (const id of ids)
      await appendAudit(viewer, {
        module: "M16",
        action: "m16.timetableSlot.published",
        targetType: "timetableSlot",
        targetId: id,
        fields: ["published"],
      });
    return json({ ids }, 200);
  }),
  writeRoute("post", "/timetable-print", read, async ({ viewer, request }) => {
    const { kind, id } = await readBody(request, TimetablePrintSchema);
    if (
      !ofTenant(db.roleProfiles, viewer.tenantId).some(
        (p) => p.kind === "staff" && p.personId === viewer.personId && p.status === "active",
      )
    )
      throw new ApiFailure("not_found");
    const rows = ofTenant(db.timetableSlots, viewer.tenantId)
      .filter((s) => {
        if (db.draftSlots.includes(s.id)) return false;
        const g = group(viewer, classOf(viewer, s));
        return (
          allowedAt(viewer, read.permission, g.institutionId, g.campusId) &&
          (kind === "class"
            ? g.id === id
            : kind === "room"
              ? s.roomId === id
              : s.staffProfileIds.includes(id))
        );
      })
      .sort((a, b) => a.weekday - b.weekday || a.start.localeCompare(b.start));
    if (!rows.length) throw new ApiFailure("not_found");
    if (rows.length > 500) throw new ApiFailure("conflict");
    await appendAudit(viewer, {
      module: "M16",
      action: "m16.timetable.printed",
      targetType: "timetable",
      targetId: id,
      fields: ["kind"],
    });
    return json(rows, 200);
  }),
];
