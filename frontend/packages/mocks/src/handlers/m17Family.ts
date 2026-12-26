import { ApiFailure, familyOf, ofTenant, type Viewer } from "../context";
import { mockDb } from "../db";

export function isStaff(viewer: Viewer): boolean {
  return ofTenant(mockDb.roleProfiles, viewer.tenantId).some(
    (row) => row.kind === "staff" && row.personId === viewer.personId,
  );
}

export function familyLearners(viewer: Viewer): Set<string> {
  const family = familyOf(viewer);
  const learners = new Set(
    ofTenant(mockDb.learners, viewer.tenantId)
      .filter((row) => family.has(row.personId))
      .map((row) => row.id),
  );
  if (learners.size === 0) throw new ApiFailure("forbidden");
  return learners;
}
