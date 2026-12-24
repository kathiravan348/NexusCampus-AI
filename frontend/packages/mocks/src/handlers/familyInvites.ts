import { PersonSchema, type Role, type Person } from "@nexus/contracts";
import type { z } from "zod";
import { ApiFailure, ofTenant, familyOf, READ_RESTRICTED, type Viewer } from "../context";
import { mockDb } from "../db";
import { allowedAt } from "./m02Granting";
import { newId, type InviteUserInputSchema } from "./m02Store";

function refused(path: string, message: string): never {
  throw new ApiFailure("invalid_request", [{ path, message }]);
}
export function invitePerson(
  viewer: Viewer,
  input: z.infer<typeof InviteUserInputSchema>,
  role: Role,
  email: string,
  now: string,
): Person {
  const { tenantId } = viewer;
  if (!input.personId)
    return PersonSchema.parse({
      id: newId("per"),
      tenantId,
      legalName: input.legalName,
      preferredName: null,
      dateOfBirth: null,
      isMinor: false,
      email,
      phone: null,
      preferredLocale: null,
      retentionState: "active",
      createdAt: now,
      updatedAt: now,
    });
  const kind = role.name.toLowerCase();
  if (
    !role.system ||
    !["guardian", "learner"].includes(kind) ||
    input.scope.kind !== "own" ||
    input.staffProfile
  )
    refused("personId", "Choose a family role");
  const person = ofTenant(mockDb.people, tenantId).find((p) => p.id === input.personId);
  if (!person || person.retentionState !== "active" || person.id === viewer.personId)
    throw new ApiFailure("not_found");
  const rights = [
    "m02.user.invite",
    "m02.user.read",
    ...role.permissions,
    ...(person.isMinor ? [READ_RESTRICTED] : []),
  ];
  let active = false;
  for (const p of ofTenant(mockDb.roleProfiles, tenantId)) {
    if (p.personId !== person.id || p.kind !== kind || p.status !== "active") continue;
    const institution = ofTenant(mockDb.institutions, tenantId).find(
      (i) => i.id === p.institutionId,
    );
    if (!institution) throw new ApiFailure("not_found");
    const today = new Intl.DateTimeFormat("sv-SE", {
      timeZone: institution.locale.timeZone,
    }).format(new Date(now));
    if (p.effectiveFrom > today || (p.effectiveTo && p.effectiveTo < today)) continue;
    active = true;
    if (!rights.every((right) => allowedAt(viewer, right, p.institutionId, p.campusId)))
      throw new ApiFailure("not_found");
    if (!mockDb.liveAt[p.institutionId])
      throw new ApiFailure("conflict", [
        { path: "personId", message: "Institution is still in setup" },
      ]);
  }
  const family = familyOf({ ...viewer, personId: person.id });
  if (!active || (kind === "guardian" && (person.isMinor || family.size <= 1)))
    throw new ApiFailure("not_found");
  for (const child of ofTenant(mockDb.learners, tenantId)) {
    if (child.personId === person.id || !family.has(child.personId)) continue;
    if (!rights.every((right) => allowedAt(viewer, right, child.institutionId, child.campusId)))
      throw new ApiFailure("not_found");
    if (!mockDb.liveAt[child.institutionId])
      throw new ApiFailure("conflict", [
        { path: "personId", message: "Institution is still in setup" },
      ]);
  }
  if (
    !person.email ||
    person.email.trim().toLowerCase() !== email ||
    person.legalName !== input.legalName.trim()
  )
    refused("personId", "Record no longer matches");
  if (ofTenant(mockDb.users, tenantId).some((u) => u.personId === person.id))
    throw new ApiFailure("conflict", [
      { path: "personId", message: "This person already has an account" },
    ]);
  return person;
}
