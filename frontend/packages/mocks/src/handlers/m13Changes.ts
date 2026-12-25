import type { Learner, LearnerChange } from "@nexus/contracts";
import { ApiFailure, ofTenant, tenantDate, type Viewer } from "../context";
import { mockDb as db } from "../db";
import { allowedAt } from "./m02Granting";
import { audit, conflict, enrolmentOf, storeEnrolment } from "./m13WritesShared";
import { invalid, own, upsert } from "./m15Writes";

const states = {
  pause: ["enrolled"],
  resume: ["on_leave"],
  move: ["enrolled", "on_leave"],
  withdraw: ["enrolled", "on_leave"],
  return: ["withdrawn"],
};
export async function change(v: Viewer, old: Learner, data: LearnerChange) {
  const today = tenantDate(v.tenantId);
  const { action } = data;
  const active = ofTenant(db.enrolments, v.tenantId).filter(
    (e) => e.learnerId === old.id && e.status === "active",
  );
  if (
    old.retentionState !== "active" ||
    old.updatedAt !== data.expectedAt ||
    !states[action].includes(old.status) ||
    active.length !== data.activeIds.length ||
    active.some((e) => !data.activeIds.includes(e.id))
  )
    conflict("status", "Reload learner");
  for (const row of active) {
    const group = own(db.classGroups, v, row.classGroupId);
    if (
      group.institutionId !== old.institutionId ||
      !allowedAt(v, "m13.learner.manage", old.institutionId, group.campusId ?? old.campusId)
    )
      throw new ApiFailure("not_found");
  }
  const role = own(db.roleProfiles, v, old.roleProfileId);
  if (
    role.institutionId !== old.institutionId ||
    !allowedAt(v, "m13.learner.manage", old.institutionId, role.campusId)
  )
    throw new ApiFailure("not_found");
  if (role.kind !== "learner" || role.status !== (action === "return" ? "inactive" : "active"))
    conflict("status", "Check role profile");
  const updatedAt = new Date(Math.max(Date.now(), Date.parse(old.updatedAt) + 1)).toISOString();
  const learner: Learner = { ...old, updatedAt };
  const closeIds = new Set<string>();
  let end = "";
  if (data.action === "withdraw") {
    end = data.lastDay;
    if (
      end > today ||
      end < old.admissionDate ||
      end < role.effectiveFrom ||
      active.some((e) => e.effectiveFrom > end)
    )
      invalid("lastDay", "Check leaving date");
    active.forEach((e) => closeIds.add(e.id));
    learner.status = "withdrawn";
    learner.leftOn = end;
  } else if (data.action === "move") {
    const source = active.find((e) => e.id === data.sourceId);
    const dest = ofTenant(db.classGroups, v.tenantId).find(
      (g) => g.id === data.enrolment.classGroupId,
    );
    if (
      !source ||
      !dest ||
      source.classGroupId === dest.id ||
      source.programId !== dest.programId ||
      source.academicYearId !== dest.academicYearId
    )
      return invalid("classGroupId", "Check destination");
    const first = data.enrolment.effectiveFrom;
    if (first <= source.effectiveFrom || first > today) invalid("effectiveFrom", "Check move date");
    end = new Date(Date.parse(first) - 86400000).toISOString().slice(0, 10);
    closeIds.add(source.id);
  } else if (data.action === "return") {
    if (
      active.length ||
      !old.leftOn ||
      data.enrolment.effectiveFrom <= old.leftOn ||
      data.enrolment.effectiveFrom > today
    )
      invalid("effectiveFrom", "Check return date");
    learner.status = "enrolled";
    learner.leftOn = null;
  } else learner.status = action === "pause" ? "on_leave" : "enrolled";
  const entry =
    "enrolment" in data
      ? enrolmentOf(
          v,
          learner,
          data.enrolment,
          "",
          undefined,
          data.action === "move" ? data.sourceId : undefined,
        )
      : null;
  if (action === "withdraw" || action === "return")
    db.roleProfiles = upsert(db.roleProfiles, {
      ...role,
      status: action === "return" ? "active" : "inactive",
      effectiveTo: learner.leftOn,
      updatedAt,
    });
  db.learners = upsert(db.learners, learner);
  db.enrolments = db.enrolments.map((e) =>
    closeIds.has(e.id) ? { ...e, status: "withdrawn", effectiveTo: end, updatedAt } : e,
  );
  if (entry) await storeEnrolment(v, entry);
  for (const id of closeIds) await audit(v, "enrolment.withdrawn", id, ["status", "effectiveTo"]);
  await audit(v, "learner." + action, old.id, Object.keys(data));
  return learner;
}
