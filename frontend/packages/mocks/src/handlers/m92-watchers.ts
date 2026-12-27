import { ofTenant, tenantDate } from "../context";
import { mockDb } from "../db";

/** Who can be chosen to watch cameras (D349), as the backend's `m92/watchers.py`. */
const CLASSROOM: readonly string[] = ["m17.attendance.mark", "m02.role.manage"];
const ELSEWHERE = "m60.gate.record";

export interface Watcher {
  readonly personId: string;
  readonly name: string;
  readonly campuses: string[];
  readonly classrooms: string[];
}
export const inForce = (from: string, to: string | null, today: string) =>
  from <= today && (to === null || to >= today);

/** Staff who can be chosen today, by staff profile, with the campuses where a role in force lets them. */
export function watchers(tenantId: string): Map<string, Watcher> {
  const today = tenantDate(tenantId);
  const drivers = new Set<string>(
    ofTenant(mockDb.driverAssignments, tenantId)
      .filter((row) => inForce(row.validFrom, row.validTo, today))
      .map((row) => row.driverStaffProfileId),
  );
  const found = new Map<string, Watcher>();
  for (const profile of ofTenant(mockDb.roleProfiles, tenantId)) {
    const person = mockDb.people.find((row) => row.id === profile.personId);
    const user = ofTenant(mockDb.users, tenantId).find((row) => row.personId === profile.personId);
    if (
      profile.kind !== "staff" ||
      profile.status !== "active" ||
      !inForce(profile.effectiveFrom, profile.effectiveTo, today) ||
      user?.status !== "active" ||
      person === undefined
    )
      continue;
    const assigned = ofTenant(mockDb.roleAssignments, tenantId).filter(
      (row) => row.userId === user.id && inForce(row.effectiveFrom, row.effectiveTo, today),
    );
    const holds = (campusId: string, codes: readonly string[]) =>
      assigned.some(({ roleId, scope }) => {
        const role = mockDb.roles.find((row) => row.id === roleId && row.tenantId === tenantId);
        if (!role?.permissions.some((code) => codes.includes(code))) return false;
        const campus = mockDb.campuses.find((row) => row.id === campusId);
        const school = mockDb.institutions.find((row) => row.id === campus?.institutionId);
        const target = {
          group: school?.groupId,
          institution: school?.id,
          campus: campusId,
          class: mockDb.classGroups.find(
            (row) => row.id === scope.targetId && row.campusId === campusId,
          )?.id,
          department: undefined,
          own: undefined,
        }[scope.kind];
        return target !== undefined && target !== null && target === scope.targetId;
      });
    const at = ofTenant(mockDb.campuses, tenantId)
      .filter(
        (row) =>
          row.institutionId === profile.institutionId &&
          (profile.campusId === null || profile.campusId === row.id),
      )
      .map((row) => row.id);
    const campuses = at.filter((id) => holds(id, [...CLASSROOM, ELSEWHERE]));
    if (campuses.length === 0) continue;
    found.set(profile.id, {
      personId: person.id,
      name: person.legalName,
      campuses,
      classrooms: drivers.has(profile.id) ? [] : campuses.filter((id) => holds(id, CLASSROOM)),
    });
  }
  return found;
}
