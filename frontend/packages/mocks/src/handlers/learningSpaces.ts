import type { CourseSpace } from "@nexus/contracts";
import { ofTenant, type Viewer } from "../context";
import { mockDb } from "../db";
import { allowedAt } from "./m02Granting";
import { classesAt } from "./places";
import { found } from "./route";

/** The right holds for a whole institution or more, not only for a campus or some classes. */
function isWide(viewer: Viewer, permission: string): boolean {
  return ofTenant(mockDb.institutions, viewer.tenantId).some((row) =>
    allowedAt(viewer, permission, row.id, null),
  );
}

/**
 * Who sees and who manages a course space, as the backend's `m30/access.py`: with the right to
 * manage, the spaces at its places; for everybody the published spaces they teach or are enrolled in.
 */
export function learningSpaceAccess(viewer: Viewer, managePermission: string) {
  const { tenantId, personId, permissions } = viewer;
  const staffIds = new Set(
    ofTenant(mockDb.roleProfiles, tenantId)
      .filter((row) => row.kind === "staff" && row.personId === personId)
      .map((row) => row.id),
  );
  const learnerIds = new Set(
    ofTenant(mockDb.learners, tenantId)
      .filter((row) => row.personId === personId)
      .map((row) => row.id),
  );
  const enrolments = ofTenant(mockDb.enrolments, tenantId).filter((row) =>
    learnerIds.has(row.learnerId),
  );
  const teaches = (space: CourseSpace) => space.staffProfileIds.some((id) => staffIds.has(id));
  const all = ofTenant(mockDb.courseSpaces, tenantId);
  const right = permissions.has(managePermission);
  const wide = right && isWide(viewer, managePermission);
  const classes = right ? classesAt(viewer, managePermission) : new Set<string>();
  const managedIds = new Set(
    all
      .filter(
        (space) =>
          right &&
          (teaches(space) ||
            space.classGroupIds.some((id) => classes.has(id)) ||
            (space.classGroupIds.length === 0 &&
              allowedAt(viewer, managePermission, space.institutionId, null))),
      )
      .map((space) => space.id),
  );
  const spaces = all.filter(
    (space) =>
      managedIds.has(space.id) ||
      (space.status === "published" &&
        (teaches(space) ||
          enrolments.some(
            (row) =>
              row.classGroupId !== null &&
              space.classGroupIds.includes(row.classGroupId) &&
              (space.academicYearId === null || row.academicYearId === space.academicYearId),
          ))),
  );
  const spaceById = (id: string | null | undefined) =>
    found(spaces.find((space) => space.id === id));
  /** Without a course the row belongs to the whole institution. */
  const manages = (space: CourseSpace | null) => (space === null ? wide : managedIds.has(space.id));
  const readClassRows = (space: CourseSpace | null) =>
    (space !== null && teaches(space)) || (learnerIds.size === 0 && manages(space));
  return { spaces, spaceById, readClassRows, learnerIds, teaches, wide, managedIds, manages };
}
