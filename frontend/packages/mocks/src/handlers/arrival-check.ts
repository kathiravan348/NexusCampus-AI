import { ArrivalCheckSchema, pageSchema, type AttendanceSession } from "@nexus/contracts";
import { entitled, ofTenant, tenantDate } from "../context";
import { mockDb as db } from "../db";
import { list, type RouteContext } from "./route";
import { snapshot } from "./m52-clearance";
export function arrivalCheck(
  ctx: RouteContext,
  session: AttendanceSession,
  roster: { learnerId: string }[],
) {
  const t = ctx.viewer.tenantId;
  const campus = ofTenant(db.classGroups, t).find((g) => g.id === session.classGroupId)?.campusId;
  const arrived = new Set<string>();
  const boarded = new Set<string>();
  if (campus && entitled(t, "M52"))
    for (const trip of ofTenant(db.transportTrips, t)) {
      if (
        trip.date !== session.date ||
        trip.status !== "completed" ||
        !ofTenant(db.transportRoutes, t).some(
          (r) => r.id === trip.routeId && r.campusId === campus && r.direction === "to_campus",
        )
      )
        continue;
      const state = snapshot(trip);
      const aboard = new Set<string>();
      for (const s of ofTenant(db.boardingScans, t)
        .filter((s) => s.tripId === trip.id)
        .sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.id.localeCompare(b.id))) {
        if (s.event === "boarded") aboard.add(s.learnerId);
        if (s.event === "absent") aboard.delete(s.learnerId);
      }
      for (const id of aboard) {
        boarded.add(id);
        if (state.cleared && state.arrived.has(id)) arrived.add(id);
      }
    }
  const logs = entitled(t, "M60") ? ofTenant(db.gateLogEntries, t) : [];
  const corrected = new Set(logs.map((x) => x.correctsEntryId));
  const gaps = roster.flatMap(({ learnerId }) => {
    const learner = ofTenant(db.learners, t).find(
      (l) => l.id === learnerId && l.campusId === campus && l.retentionState === "active",
    );
    if (!learner || !campus) return [];
    const mark = ofTenant(db.attendanceMarks, t)
      .filter(
        (m) => m.learnerId === learnerId && m.sessionId === session.id && m.method === "manual",
      )
      .sort((a, b) => Date.parse(a.markedAt) - Date.parse(b.markedAt))
      .at(-1);
    if (mark && mark.status !== "absent") return [];
    if (
      logs.some(
        (x) =>
          x.campusId === campus &&
          x.direction === "in" &&
          x.subjectKind === "learner" &&
          x.subjectRefId === learner.roleProfileId &&
          !corrected.has(x.id) &&
          tenantDate(t, x.at) === session.date,
      )
    )
      arrived.add(learnerId);
    const reason = arrived.has(learnerId)
      ? mark
        ? "absent"
        : session.status === "open"
          ? "pending"
          : "missing"
      : boarded.has(learnerId)
        ? "arrival"
        : null;
    return reason ? [ArrivalCheckSchema.parse({ learnerId, reason })] : [];
  });
  return list(
    ctx,
    gaps.sort((a, b) => a.learnerId.localeCompare(b.learnerId)),
    pageSchema(ArrivalCheckSchema),
  );
}
