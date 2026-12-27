import { ofTenant, type Viewer, tenantDate } from "../context";
import { mockDb } from "../db";
import { allowedAt } from "./m02Granting";

/** Classes the viewer's own role assignments name for `permission`. */
function ownClasses(viewer: Viewer, permission: string): ReadonlySet<string> {
  const roles = new Set(
    ofTenant(mockDb.roles, viewer.tenantId)
      .filter((role) => role.permissions.includes(permission))
      .map((role) => role.id),
  );
  return new Set(
    ofTenant(mockDb.roleAssignments, viewer.tenantId).flatMap((row) =>
      row.userId === viewer.userId &&
      row.scope.kind === "class" &&
      row.scope.targetId !== null &&
      roles.has(row.roleId)
        ? [row.scope.targetId]
        : [],
    ),
  );
}

/** Classes at a place of the viewer's right, as the backend's `m15/places.py`. */
export function classesAt(viewer: Viewer, permission: string): ReadonlySet<string> {
  const own = ownClasses(viewer, permission);
  return new Set(
    ofTenant(mockDb.classGroups, viewer.tenantId)
      .filter(
        (row) => own.has(row.id) || allowedAt(viewer, permission, row.institutionId, row.campusId),
      )
      .map((row) => row.id),
  );
}

export function offeringsAt(viewer: Viewer, permission: string): ReadonlySet<string> {
  const classes = classesAt(viewer, permission);
  return new Set(
    ofTenant(mockDb.subjectOfferings, viewer.tenantId)
      .filter((row) => classes.has(row.classGroupId))
      .map((row) => row.id),
  );
}

export function learnersAt(viewer: Viewer, permission: string): ReadonlySet<string> {
  const own = ownClasses(viewer, permission);
  const today = tenantDate(viewer.tenantId);
  // A learner who left the class is no longer within a right given for that class.
  const members = new Set(
    ofTenant(mockDb.enrolments, viewer.tenantId)
      .filter(
        (row) =>
          own.has(row.classGroupId) && (row.effectiveTo === null || row.effectiveTo >= today),
      )
      .map((row) => row.learnerId),
  );
  return new Set(
    ofTenant(mockDb.learners, viewer.tenantId)
      .filter(
        (row) =>
          members.has(row.id) || allowedAt(viewer, permission, row.institutionId, row.campusId),
      )
      .map((row) => row.id),
  );
}

/** Admissions belong to the campus of the enquiry, or to the whole institution when none was chosen. */
export function enquiriesAt(viewer: Viewer, permission: string): ReadonlySet<string> {
  return new Set(
    ofTenant(mockDb.enquiries, viewer.tenantId)
      .filter((row) => allowedAt(viewer, permission, row.institutionId, row.campusId))
      .map((row) => row.id),
  );
}

export function applicationsAt(viewer: Viewer, permission: string): ReadonlySet<string> {
  const enquiries = ofTenant(mockDb.enquiries, viewer.tenantId);
  return new Set(
    ofTenant(mockDb.applications, viewer.tenantId)
      .filter((row) => {
        const campus = enquiries.find((enquiry) => enquiry.id === row.enquiryId)?.campusId ?? null;
        return allowedAt(viewer, permission, row.institutionId, campus);
      })
      .map((row) => row.id),
  );
}

/** Attendance sessions of classes in reach; one without a class belongs to its whole institution. */
export function sessionsAt(viewer: Viewer, permission: string): ReadonlySet<string> {
  const classes = classesAt(viewer, permission);
  return new Set(
    ofTenant(mockDb.attendanceSessions, viewer.tenantId)
      .filter((row) =>
        row.classGroupId === null
          ? allowedAt(viewer, permission, row.institutionId, null)
          : classes.has(row.classGroupId),
      )
      .map((row) => row.id),
  );
}
