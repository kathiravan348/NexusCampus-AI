import {
  AttendanceSessionInputSchema,
  AttendanceSessionSchema,
  type AttendanceSession,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, type Viewer } from "../context";
import { mockDb as db } from "../db";
import { found } from "./route";
import { appendAudit, writeRoute, readBody, json } from "./write";
import { allowedAt } from "./m02Granting";

const guard = { module: "M17", permission: "m17.attendance.mark" } as const;
export function access(
  v: Viewer,
  id: string | null,
  denied: "forbidden" | "not_found" = "forbidden",
  permission: string = guard.permission,
) {
  const today = new Date().toISOString().slice(0, 10);
  const staff = ofTenant(db.roleProfiles, v.tenantId).find(
    (r) =>
      r.kind === "staff" &&
      r.personId === v.personId &&
      r.status === "active" &&
      r.effectiveFrom <= today &&
      (!r.effectiveTo || r.effectiveTo >= today),
  );
  if (!staff) throw new ApiFailure("forbidden");
  const g = found(ofTenant(db.classGroups, v.tenantId).find((g) => g.id === id));
  if (!allowedAt(v, permission, g.institutionId, g.campusId)) throw new ApiFailure(denied);
  return { staff, g };
}

export function sessionHandlers(roster: (row: AttendanceSession) => { learnerId: string }[]) {
  const path = "/attendance-sessions";
  return [
    writeRoute("post", path, guard, async ({ viewer, request }) => {
      const input = await readBody(request, AttendanceSessionInputSchema);
      const { classGroupId, date, timetableSlotId } = input;
      const { tenantId } = viewer;
      const { staff, g } = access(viewer, classGroupId, "not_found");
      if (
        timetableSlotId &&
        !ofTenant(db.timetableSlots, tenantId).some(
          (s) =>
            s.id === timetableSlotId &&
            !db.draftSlots.includes(s.id) &&
            s.academicYearId === g.academicYearId &&
            s.weekday === (new Date(date).getUTCDay() || 7) &&
            s.effectiveFrom <= date &&
            (!s.effectiveTo || s.effectiveTo >= date) &&
            ofTenant(db.subjectOfferings, tenantId).some(
              (o) => o.id === s.subjectOfferingId && o.classGroupId === classGroupId,
            ),
        )
      )
        throw new ApiFailure("invalid_request");
      const mode = timetableSlotId ? "period" : "daily";
      if (
        ofTenant(db.attendanceSessions, tenantId).some(
          (s) =>
            s.date === date &&
            s.mode === mode &&
            s.classGroupId === classGroupId &&
            s.timetableSlotId === timetableSlotId,
        )
      )
        throw new ApiFailure("conflict");
      const now = new Date().toISOString();
      const row = AttendanceSessionSchema.parse({
        ...input,
        id: crypto.randomUUID(),
        tenantId,
        mode,
        institutionId: g.institutionId,
        status: "open",
        takenByStaffProfileId: staff.id,
        submittedAt: null,
        eventLabel: null,
        createdAt: now,
        updatedAt: now,
      });
      if (!roster(row).length) throw new ApiFailure("invalid_request");
      db.attendanceSessions.push(row);
      await appendAudit(viewer, {
        module: "M17",
        action: "m17.attendanceSession.created",
        targetType: "attendanceSession",
        targetId: row.id,
        fields: Object.keys(input),
      });
      return json(row, 201);
    }),
    ...(["submit", "lock"] as const).map((action) =>
      writeRoute("post", path + "/:id/" + action, guard, async ({ viewer, params }) => {
        const row = found(
          ofTenant(db.attendanceSessions, viewer.tenantId).find((s) => s.id === params["id"]),
        );
        access(viewer, row.classGroupId);
        if (row.status !== (action === "submit" ? "open" : "submitted"))
          throw new ApiFailure("conflict");
        const now = new Date().toISOString();
        if (action === "submit") {
          const marks = new Set(
            ofTenant(db.attendanceMarks, viewer.tenantId)
              .filter((m) => m.sessionId === row.id)
              .map((m) => m.learnerId),
          );
          const learners = roster(row);
          if (!learners.length || learners.some((l) => !marks.has(l.learnerId)))
            throw new ApiFailure("conflict");
          row.submittedAt = now;
        }
        row.status = action === "submit" ? "submitted" : "locked";
        row.updatedAt = now;
        await appendAudit(viewer, {
          module: "M17",
          action: "m17.attendanceSession." + row.status,
          targetType: "attendanceSession",
          targetId: row.id,
          fields: action === "submit" ? ["status", "submittedAt"] : ["status"],
        });
        return json(row, 200);
      }),
    ),
  ];
}
