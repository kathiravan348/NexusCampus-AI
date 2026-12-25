import type { SubjectOffering } from "@nexus/contracts";
import { ofTenant } from "../context";
import { mockDb } from "../db";

/** Learners placed in the offering's class today: roll numbers in natural order, one row each. */
export function rosterFor(offering: SubjectOffering | undefined) {
  if (!offering) return [];
  const today = new Date().toISOString().slice(0, 10);
  const learners = new Set(ofTenant(mockDb.learners, offering.tenantId).map((row) => row.id));
  const placements = ofTenant(mockDb.enrolments, offering.tenantId)
    .filter(
      (row) =>
        learners.has(row.learnerId) &&
        row.classGroupId === offering.classGroupId &&
        row.effectiveFrom <= today &&
        (row.effectiveTo === null || row.effectiveTo >= today),
    )
    .sort(
      (a, b) =>
        Number(a.rollNumber === null) - Number(b.rollNumber === null) ||
        (a.rollNumber ?? "").localeCompare(b.rollNumber ?? "", "en", { numeric: true }) ||
        a.learnerId.localeCompare(b.learnerId),
    );
  const seen = new Set<string>();
  return placements.flatMap(({ learnerId, rollNumber }) => {
    if (seen.has(learnerId)) return [];
    seen.add(learnerId);
    return [{ learnerId, rollNumber }];
  });
}
