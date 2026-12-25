import {
  PromotionDecisionSchema,
  RolloverRunSchema,
  type Enrolment,
  type PromotionDecision,
  type RolloverCounts,
  type RolloverRun,
} from "@nexus/contracts";
import { ofTenant } from "../context";
import { mockDb } from "../db";
import { newId } from "./write";

/* The dry run of a year-end and what changed since (D84, D324), as `m86/service.py` and `m86/decisions.py`. */

type Scope = Pick<
  RolloverRun,
  "tenantId" | "institutionId" | "fromAcademicYearId" | "toAcademicYearId"
> & { readonly id: string };
type DecisionPlan = readonly [PromotionDecision["action"], string | null, string | null];

export const decisionsOf = (run: { readonly id: string }) =>
  mockDb.promotionDecisions.filter((row) => row.runId === run.id);

export function countsOf(decisions: readonly PromotionDecision[]): RolloverCounts {
  const counts: RolloverCounts = { promote: 0, detain: 0, graduate: 0, transfer: 0, skip: 0 };
  for (const decision of decisions) counts[decision.action] += 1;
  return counts;
}

export function bump(run: RolloverRun, changes: Partial<RolloverRun>): RolloverRun {
  const now = new Date().toISOString();
  const updatedAt = Date.parse(now) >= Date.parse(run.updatedAt) ? now : run.updatedAt;
  return Object.assign(run, RolloverRunSchema.parse({ ...run, ...changes, updatedAt }));
}

/** Enrolments of the old year in the institution; the newest per learner comes first. */
export function placements(run: Scope): Enrolment[] {
  const groups = new Set(
    ofTenant(mockDb.classGroups, run.tenantId)
      .filter((row) => row.institutionId === run.institutionId)
      .map((row) => row.id),
  );
  return ofTenant(mockDb.enrolments, run.tenantId)
    .filter((row) => row.academicYearId === run.fromAcademicYearId && groups.has(row.classGroupId))
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom));
}

/** Promotes to the parallel class of the next level, else graduates or skips with a reason. */
export function dryRun(run: Scope): PromotionDecision[] {
  const groups = ofTenant(mockDb.classGroups, run.tenantId).filter(
    (row) => row.institutionId === run.institutionId,
  );
  const levels = ofTenant(mockDb.yearLevels, run.tenantId);
  const classesOf = (year: string, programId: string, levelId: string | null) =>
    groups
      .filter(
        (row) =>
          row.academicYearId === year && row.programId === programId && row.yearLevelId === levelId,
      )
      .sort((a, b) => a.code.localeCompare(b.code) || a.id.localeCompare(b.id));
  const seen = new Set<string>();
  const decisions: PromotionDecision[] = [];
  for (const enrolment of placements(run)) {
    if (enrolment.status !== "active" || seen.has(enrolment.learnerId)) continue;
    seen.add(enrolment.learnerId);
    const group = groups.find((row) => row.id === enrolment.classGroupId)!;
    const level = levels.find((row) => row.id === group.yearLevelId);
    const next = levels.find(
      (row) => row.programId === level?.programId && row.order === level.order + 1,
    );
    const targets = next ? classesOf(run.toAcademicYearId, next.programId, next.id) : [];
    const place = classesOf(run.fromAcademicYearId, group.programId, group.yearLevelId).indexOf(
      group,
    );
    const target = targets[Math.min(place, targets.length - 1)];
    let plan: DecisionPlan = ["skip", null, "m86.promotion.noTargetGroup"];
    if (!level) plan = ["skip", null, "m86.promotion.noYearLevel"];
    else if (!next) plan = ["graduate", null, null];
    else if (target) plan = ["promote", target.id, null];
    decisions.push(
      PromotionDecisionSchema.parse({
        id: newId("pd"),
        tenantId: run.tenantId,
        runId: run.id,
        learnerId: enrolment.learnerId,
        action: plan[0],
        toClassGroupId: plan[1],
        reasonKey: plan[2],
        overriddenByStaffProfileId: null,
      }),
    );
  }
  return decisions;
}

/** Learners whose class ended since the dry run, and learners who joined. */
export function changedSince(run: RolloverRun): number {
  const active = new Set(
    placements(run)
      .filter((row) => row.status === "active")
      .map((row) => row.learnerId),
  );
  const decisions = decisionsOf(run);
  const decided = new Set(decisions.map((row) => row.learnerId));
  return (
    decisions.filter((row) => row.action !== "skip" && !active.has(row.learnerId)).length +
    [...active].filter((id) => !decided.has(id)).length
  );
}

/** Plans again; a decision of staff stays while the learner is still in the class. */
export function planAgain(run: RolloverRun) {
  const plans = new Map(dryRun(run).map((row) => [row.learnerId, row]));
  for (const decision of decisionsOf(run)) {
    const plan = plans.get(decision.learnerId);
    plans.delete(decision.learnerId);
    if (plan && decision.overriddenByStaffProfileId !== null) continue;
    Object.assign(
      decision,
      plan
        ? { ...plan, id: decision.id }
        : {
            action: "skip",
            toClassGroupId: null,
            reasonKey: "m86.promotion.placementChanged",
            overriddenByStaffProfileId: null,
          },
    );
  }
  mockDb.promotionDecisions.push(...plans.values());
}

const LEAVING = { graduate: "graduated", transfer: "transferred_out" } as const;
const dayBefore = (day: string) =>
  new Date(Date.parse(day) - 86_400_000).toISOString().slice(0, 10);

/** Moves the learners and keeps what it changed for a roll-back. */
export function applyRun(run: RolloverRun) {
  const now = new Date().toISOString();
  const year = mockDb.calendars.find((row) => row.id === run.toAcademicYearId)!;
  const closes = dayBefore(year.startsOn);
  const later = (from: string) => (from > closes ? from : closes);
  for (const decision of decisionsOf(run)) {
    const old = placements(run).find(
      (row) => row.learnerId === decision.learnerId && row.status === "active",
    );
    const learner = mockDb.learners.find((row) => row.id === decision.learnerId);
    if (decision.action === "skip" || !old || !learner) continue;
    const undo = { runId: run.id, oldId: old.id, learnerId: learner.id, status: learner.status };
    Object.assign(old, { status: "completed", effectiveTo: later(old.effectiveFrom) });
    const group = mockDb.classGroups.find((row) => row.id === decision.toClassGroupId);
    let enrolmentId: string | null = null;
    if (group) {
      enrolmentId = newId("enr");
      mockDb.enrolments.push({
        id: enrolmentId,
        tenantId: run.tenantId,
        learnerId: learner.id,
        academicYearId: run.toAcademicYearId,
        programId: group.programId,
        yearLevelId: group.yearLevelId,
        classGroupId: group.id,
        rollNumber: null,
        status: "active",
        effectiveFrom: year.startsOn,
        effectiveTo: null,
        createdAt: now,
        updatedAt: now,
      });
    }
    if (decision.action === "graduate" || decision.action === "transfer") {
      const leftOn = later(learner.admissionDate);
      Object.assign(learner, { status: LEAVING[decision.action], leftOn });
    }
    mockDb.rolloverMoves.push({ ...undo, newId: enrolmentId, action: decision.action });
  }
}

/** Undoes the moves of a run, or answers false when one of them was changed since. */
export function undoRun(run: RolloverRun): boolean {
  const moves = mockDb.rolloverMoves.filter((row) => row.runId === run.id);
  const enrolment = (id: string | null) => mockDb.enrolments.find((row) => row.id === id);
  const learner = (id: string) => mockDb.learners.find((row) => row.id === id);
  const changed = moves.some((move) => {
    const next = enrolment(move.newId);
    const leaving = move.action === "graduate" || move.action === "transfer";
    return (
      enrolment(move.oldId)?.status !== "completed" ||
      (move.newId !== null && next?.status !== "active") ||
      (leaving && learner(move.learnerId)?.status !== LEAVING[move.action as "graduate"]) ||
      mockDb.enrolments.some(
        (row) =>
          row.learnerId === move.learnerId && row.status === "active" && row.id !== move.newId,
      )
    );
  });
  if (changed) return false;
  for (const move of moves) {
    Object.assign(enrolment(move.oldId)!, { status: "active", effectiveTo: null });
    if (move.action === "graduate" || move.action === "transfer") {
      Object.assign(learner(move.learnerId)!, { status: move.status, leftOn: null });
    }
  }
  const made = new Set(moves.map((move) => move.newId));
  mockDb.enrolments = mockDb.enrolments.filter((row) => !made.has(row.id));
  mockDb.rolloverMoves = mockDb.rolloverMoves.filter((row) => row.runId !== run.id);
  return true;
}
