import { ofTenant, type Viewer } from "../context";
import { mockDb } from "../db";

/**
 * Institutions in setup whose content this viewer must not see, as `m01/live.py` (NEX-792): all of
 * them for a guardian or learner who is not staff today, none for everybody else.
 */
export function hiddenFrom({ tenantId, personId }: Viewer): ReadonlySet<string> {
  const today = new Date().toISOString().slice(0, 10);
  const profiles = ofTenant(mockDb.roleProfiles, tenantId).filter(
    (row) => row.personId === personId,
  );
  const staff = profiles.some(
    (row) =>
      row.kind === "staff" &&
      row.status === "active" &&
      row.effectiveFrom <= today &&
      (row.effectiveTo === null || row.effectiveTo >= today),
  );
  const family =
    profiles.some((row) => row.kind === "guardian" || row.kind === "learner") ||
    ofTenant(mockDb.guardianLinks, tenantId).some((row) => row.guardianPersonId === personId);
  if (staff || !family) return new Set();
  return new Set(
    ofTenant(mockDb.institutions, tenantId)
      .filter((row) => (mockDb.liveAt[row.id] ?? null) === null)
      .map((row) => row.id),
  );
}
