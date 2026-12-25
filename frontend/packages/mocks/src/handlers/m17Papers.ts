import {
  AttendancePaperInputSchema,
  AttendancePaperSchema,
  type AttendanceSession,
  type AttendanceStatus,
} from "@nexus/contracts";
import { ApiFailure, ofTenant } from "../context";
import { mockDb as db } from "../db";
import { allowedAt } from "./m02Granting";
import { access } from "./m17Sessions";
import { found } from "./route";
import { appendAudit, json, readBody, writeRoute } from "./write";

const READ = "m17.attendance.read";
const ATTENDED: readonly (AttendanceStatus | null)[] = ["present", "late", "remote"];

/** `POST /attendance-papers` (NEX-805): one month of closed sessions, without notes. */
export function paperHandler(roster: (row: AttendanceSession) => { learnerId: string }[]) {
  return writeRoute(
    "post",
    "/attendance-papers",
    { module: "M17", permission: READ },
    async ({ viewer, request }) => {
      const input = await readBody(request, AttendancePaperInputSchema);
      const { g } = access(viewer, input.classGroupId, "not_found", READ);
      if (
        ![READ, "m13.learner.read"].every((p) => allowedAt(viewer, p, g.institutionId, g.campusId))
      )
        throw new ApiFailure("not_found");
      const { tenantId } = viewer;
      const slots = new Map(ofTenant(db.timetableSlots, tenantId).map((s) => [s.id, s.start]));
      const inMonth = ofTenant(db.attendanceSessions, tenantId).filter(
        (s) =>
          s.classGroupId === g.id && s.mode === input.mode && s.date.startsWith(input.month + "-"),
      );
      const startOf = (s: AttendanceSession) => slots.get(s.timetableSlotId ?? "") ?? null;
      const order = (s: AttendanceSession) => [s.date, startOf(s) ?? "", s.id].join("|");
      const sessions = inMonth
        .filter((s) => s.status !== "open")
        .sort((a, b) => (order(a) < order(b) ? -1 : 1));
      const rolls = sessions.map((s) => new Set(roster(s).map((row) => row.learnerId)));
      const latest = new Map<string, { at: number; status: AttendanceStatus }>();
      for (const mark of ofTenant(db.attendanceMarks, tenantId)) {
        const key = mark.sessionId + "|" + mark.learnerId;
        const at = Date.parse(mark.markedAt);
        if (at >= (latest.get(key)?.at ?? -Infinity)) latest.set(key, { at, status: mark.status });
      }
      const enrolled = ofTenant(db.enrolments, tenantId)
        .filter(
          (e) =>
            e.classGroupId === g.id &&
            e.effectiveFrom.slice(0, 7) <= input.month &&
            (e.effectiveTo === null || e.effectiveTo.slice(0, 7) >= input.month) &&
            (input.learnerId === null || e.learnerId === input.learnerId),
        )
        .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
      const placements = new Map(enrolled.map((e) => [e.learnerId, e]));
      if (input.learnerId !== null && placements.size === 0) throw new ApiFailure("not_found");
      const rows = [...placements.values()]
        .sort(
          (a, b) =>
            Number(a.rollNumber === null) - Number(b.rollNumber === null) ||
            (a.rollNumber ?? "").localeCompare(b.rollNumber ?? "", "en", { numeric: true }) ||
            a.learnerId.localeCompare(b.learnerId),
        )
        .map(({ learnerId, rollNumber }) => {
          const learner = found(ofTenant(db.learners, tenantId).find((l) => l.id === learnerId));
          const person = found(
            ofTenant(db.people, tenantId).find((row) => row.id === learner.personId),
          );
          const statuses = sessions.map((s, i) =>
            rolls[i]!.has(learnerId) ? (latest.get(s.id + "|" + learnerId)?.status ?? null) : null,
          );
          return {
            learnerId,
            name: person.preferredName ?? person.legalName,
            learnerNumber: learner.learnerNumber,
            rollNumber,
            statuses,
            attended: statuses.filter((s) => ATTENDED.includes(s)).length,
            counted: statuses.filter((s) => s !== null).length,
          };
        })
        .filter((r) => input.threshold === null || r.attended * 100 < input.threshold * r.counted);
      await appendAudit(viewer, {
        module: "M17",
        action: "m17.attendancePaper." + (input.output === "print" ? "printed" : "exported"),
        targetType: "classGroup",
        targetId: g.id,
        fields: ["kind", "month", "mode", ...(input.learnerId ? ["learnerId"] : [])],
      });
      return json(
        AttendancePaperSchema.parse({
          className: g.name,
          openSessions: inMonth.length - sessions.length,
          sessions: sessions.map((s) => ({ id: s.id, date: s.date, start: startOf(s) })),
          rows,
        }),
      );
    },
  );
}
