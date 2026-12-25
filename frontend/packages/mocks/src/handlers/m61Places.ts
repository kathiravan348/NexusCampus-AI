import type { ClinicVisit } from "@nexus/contracts";
import { ofTenant, type Viewer } from "../context";
import { mockDb } from "../db";
import { allowedAt } from "./m02Granting";
import { learnersAt } from "./places";

/** Learners at a place of one of the viewer's `rights`, as the backend's `m61/places.py` (NEX-881). */
export function learnersWithin(viewer: Viewer, ...rights: string[]): ReadonlySet<string> {
  return new Set(rights.flatMap((right) => [...learnersAt(viewer, right)]));
}

export function campusesWithin(viewer: Viewer, right: string): ReadonlySet<string> {
  return new Set(
    ofTenant(mockDb.campuses, viewer.tenantId)
      .filter((row) => allowedAt(viewer, right, row.institutionId, row.id))
      .map((row) => row.id),
  );
}

/** A visit or an incident belongs to its campus and to the places of its learner. */
export function healthPlaces(viewer: Viewer, right: string) {
  const learners = learnersAt(viewer, right);
  const campuses = campusesWithin(viewer, right);
  const people = new Set(
    ofTenant(mockDb.learners, viewer.tenantId)
      .filter((row) => learners.has(row.id))
      .map((row) => row.personId),
  );
  const patients = new Set(
    ofTenant(mockDb.roleProfiles, viewer.tenantId)
      .filter((row) => row.kind === "learner" && people.has(row.personId))
      .map((row) => row.id),
  );
  return {
    learners,
    campuses,
    visit: (row: ClinicVisit) =>
      campuses.has(row.campusId) ||
      (row.patientKind === "learner" && patients.has(row.patientRefId)),
    incident: (row: { readonly campusId: string; readonly learnerId: string }) =>
      campuses.has(row.campusId) || learners.has(row.learnerId),
  };
}
