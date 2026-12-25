import { familyOf, ofTenant, type Viewer } from "../context";
import { mockDb } from "../db";
import { applicationsAt, learnersAt } from "./places";

/** Learners, their guardians and applicants among the given records. */
function familyPeople(tenantId: string, learners: ReadonlySet<string>, apps: ReadonlySet<string>) {
  const people = new Set(
    ofTenant(mockDb.learners, tenantId)
      .filter((row) => learners.has(row.id))
      .map((row) => row.personId),
  );
  const guardians = ofTenant(mockDb.guardianRelationships, tenantId)
    .filter((row) => people.has(row.learnerPersonId))
    .map((row) => row.guardianPersonId);
  const applicants = ofTenant(mockDb.applications, tenantId)
    .filter((row) => apps.has(row.id))
    .flatMap((row) => [row.applicantPersonId, ...row.guardianPersonIds]);
  return new Set([...people, ...guardians, ...applicants]);
}

export const familyPeopleAt = (viewer: Viewer, permission: string): ReadonlySet<string> =>
  familyPeople(viewer.tenantId, learnersAt(viewer, permission), applicationsAt(viewer, permission));

/** Colleagues, people without a family record, and families in reach, as the backend's `m02/reach.py`. */
export function peopleAt(viewer: Viewer, permission: string): ReadonlySet<string> {
  const { tenantId } = viewer;
  const ids = (rows: readonly { id: string }[]) => new Set(rows.map((row) => row.id));
  const recorded = familyPeople(
    tenantId,
    ids(ofTenant(mockDb.learners, tenantId)),
    ids(ofTenant(mockDb.applications, tenantId)),
  );
  // A guardian whose learner has no record is still a family member.
  for (const row of ofTenant(mockDb.guardianRelationships, tenantId)) {
    recorded.add(row.guardianPersonId);
  }
  const staff = new Set(
    ofTenant(mockDb.roleProfiles, tenantId)
      .filter((row) => row.kind === "staff")
      .map((row) => row.personId),
  );
  const near = familyPeopleAt(viewer, permission);
  const family = familyOf(viewer);
  return new Set(
    ofTenant(mockDb.people, tenantId)
      .map((row) => row.id)
      .filter((id) => !recorded.has(id) || staff.has(id) || near.has(id) || family.has(id)),
  );
}
