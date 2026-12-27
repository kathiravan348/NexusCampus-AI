import type { RoleScope } from "@nexus/contracts";
import { ApiFailure, ofTenant, type Viewer, tenantDate } from "../context";
import { mockDb } from "../db";

/**
 * Who may hand out which rights, and where (NEX-874, D314); equal to the backend's `m02/granting.py`:
 * a caller gives a role only at a place they manage, with only rights they hold there themselves, and
 * changes an account or a role only when they manage every place where it is used.
 */
type Place = Partial<Record<"group" | "institution" | "campus" | "class", string | null>>;

const ROLE_MANAGE = "m02.role.manage";
const SSO_MANAGE = "m02.sso.manage";

function placeOf(tenantId: string, { kind, targetId }: RoleScope): Place | null {
  const institution = (id: string | undefined): Place | null => {
    const found = ofTenant(mockDb.institutions, tenantId).find((i) => i.id === id);
    return found ? { group: found.groupId, institution: found.id } : null;
  };
  if (kind === "group") {
    return ofTenant(mockDb.groups, tenantId).some((g) => g.id === targetId)
      ? { group: targetId }
      : null;
  }
  if (kind === "institution") return institution(targetId ?? undefined);
  const record =
    kind === "campus"
      ? ofTenant(mockDb.campuses, tenantId).find((c) => c.id === targetId)
      : kind === "class"
        ? ofTenant(mockDb.classGroups, tenantId).find((c) => c.id === targetId)
        : undefined;
  const around = institution(record?.institutionId);
  if (!record || !around) return null;
  return "campusId" in record
    ? { ...around, campus: record.campusId, class: record.id }
    : { ...around, campus: record.id };
}

/** The viewer holds `permission` at this institution, or at this campus of it. */
export function allowedAt(
  viewer: Viewer,
  permission: string,
  institutionId: string,
  campusId: string | null,
): boolean {
  const row = ofTenant(mockDb.institutions, viewer.tenantId).find((i) => i.id === institutionId);
  if (!row) return false;
  const place = { group: row.groupId, institution: row.id };
  return allows(viewer, permission, campusId === null ? place : { ...place, campus: campusId });
}

/** One of the viewer's roles gives `permission` for a campus, so a form without a campus names none of them. */
export function holdsByCampus(viewer: Viewer, permission: string): boolean {
  return ofTenant(mockDb.roleAssignments, viewer.tenantId).some(
    (a) =>
      a.userId === viewer.userId &&
      a.scope.kind === "campus" &&
      mockDb.roles.some((r) => r.id === a.roleId && r.permissions.includes(permission)),
  );
}

/** The viewer holds `permission` in a scope that contains `place`. */
function allows(viewer: Viewer, permission: string, place: Place): boolean {
  return ofTenant(mockDb.roleAssignments, viewer.tenantId).some((a) => {
    if (a.userId !== viewer.userId || a.scope.targetId === null) return false;
    const role = mockDb.roles.find((r) => r.id === a.roleId && r.tenantId === viewer.tenantId);
    if (!role?.permissions.includes(permission)) return false;
    return place[a.scope.kind as keyof Place] === a.scope.targetId;
  });
}

function coversEverywhere(viewer: Viewer, permissions: readonly string[]): boolean {
  return ofTenant(mockDb.institutions, viewer.tenantId).every((i) =>
    permissions.every((code) => allows(viewer, code, { group: i.groupId, institution: i.id })),
  );
}

function covers(viewer: Viewer, permissions: readonly string[], scope: RoleScope): boolean {
  if (scope.kind === "own") return permissions.every((code) => viewer.permissions.has(code));
  const place = placeOf(viewer.tenantId, scope);
  if (!place) return coversEverywhere(viewer, permissions);
  return permissions.every((code) => allows(viewer, code, place));
}

function check(allowed: boolean): void {
  if (!allowed) throw new ApiFailure("forbidden");
}

export function assertMayGive(
  viewer: Viewer,
  right: string,
  permissions: readonly string[],
  scope: RoleScope,
): void {
  check(covers(viewer, [right, ...permissions], scope));
}

const stillCounts = (tenantId: string, effectiveTo: string | null) =>
  effectiveTo === null || effectiveTo >= tenantDate(tenantId);

export function assertManagesAccount(viewer: Viewer, right: string, userId: string): void {
  const used = ofTenant(mockDb.roleAssignments, viewer.tenantId).filter(
    (a) => a.userId === userId && stillCounts(viewer.tenantId, a.effectiveTo),
  );
  check(used.every((a) => covers(viewer, [right], a.scope)));
}

/** `roleId` = the role that changes, `null` for a new one; `added` = rights it did not have before. */
export function assertMayDefine(
  viewer: Viewer,
  roleId: string | null,
  added: readonly string[],
): void {
  check(added.every((code) => viewer.permissions.has(code)));
  const used = ofTenant(mockDb.roleAssignments, viewer.tenantId).filter(
    (a) => a.roleId === roleId && stillCounts(viewer.tenantId, a.effectiveTo),
  );
  check(used.every((a) => covers(viewer, [ROLE_MANAGE, ...added], a.scope)));
}

/** A sign-in provider decides who gets in, by email domain, everywhere. */
export function assertManagesSignIn(viewer: Viewer): void {
  check(coversEverywhere(viewer, [SSO_MANAGE]));
}
