import {
  PermissionCodeSchema,
  PermissionSchema,
  PersonSchema,
  PersonSearchSchema,
  UserSearchSchema,
  RoleAssignmentSchema,
  RoleProfileSchema,
  RoleSchema,
  SessionSchema,
  SsoProviderSchema,
  StaffNameSchema,
  UserSchema,
  pageSchema,
  type Person,
} from "@nexus/contracts";
import { z } from "zod";
import { READ_RESTRICTED, familyOf, maskPerson, ofTenant, type Viewer } from "../context";
import { mockDb } from "../db";
import { familyPeopleAt, peopleAt } from "./peopleReach";
import {
  narrowPeople,
  narrowUsers,
  personFilter,
  userFilter,
  readablePeople,
  staffNameFilter,
} from "./lists";
import { found, get, list, ok, param, searched } from "./route";
import { readBody, writeRoute } from "./write";
import { hasStaffProfile, holdsStaffRole } from "./m02Store";
import { m02WriteHandlers } from "./m02Writes";

const M = "M02";
const USER_READ = "m02.user.read";

function visiblePeople(viewer: Viewer) {
  const readable = readablePeople(viewer);
  const openTo = new Set([...familyOf(viewer), ...familyPeopleAt(viewer, READ_RESTRICTED)]);
  return {
    people: ofTenant(mockDb.people, viewer.tenantId).filter((row) => readable.has(row.id)),
    mask: (row: Person) => maskPerson(row, openTo),
  };
}

/** Session lists of other users (device, IP) are for people who manage users. */
const USER_MANAGE = "m02.user.invite";

export const MeResponseSchema = z.strictObject({
  user: UserSchema,
  person: PersonSchema,
  roleProfiles: z.array(RoleProfileSchema),
  assignments: z.array(RoleAssignmentSchema),
  permissions: z.array(PermissionCodeSchema),
});
export type MeResponse = z.infer<typeof MeResponseSchema>;

function readableUsers(viewer: Viewer) {
  const reach = peopleAt(viewer, USER_READ);
  return ofTenant(mockDb.users, viewer.tenantId).filter((row) => reach.has(row.personId));
}

export const m02Handlers = [
  get("/me", { module: M }, (ctx) => {
    const { tenantId, userId, personId } = ctx.viewer;
    return ok(MeResponseSchema, {
      user: found(mockDb.users.find((u) => u.id === userId)),
      person: maskPerson(
        found(ofTenant(mockDb.people, tenantId).find((p) => p.id === personId)),
        familyOf(ctx.viewer),
      ),
      roleProfiles: ofTenant(mockDb.roleProfiles, tenantId).filter((r) => r.personId === personId),
      assignments: ofTenant(mockDb.roleAssignments, tenantId).filter((a) => a.userId === userId),
      permissions: [...ctx.viewer.permissions].sort(),
    });
  }),

  /** Everyone may list people; without `m02.user.read` only themselves and their linked learners. */
  get("/people", { module: M }, (ctx) => {
    const { people, mask } = visiblePeople(ctx.viewer);
    const rows = narrowPeople(ctx.viewer, people, personFilter(ctx.url));
    return list(ctx, rows, pageSchema(PersonSchema), mask);
  }),
  writeRoute("post", "/people/search", { module: M, permission: null }, async (ctx) => {
    const { people, mask } = visiblePeople(ctx.viewer);
    const wanted = await readBody(ctx.request, PersonSearchSchema);
    const rows = narrowPeople(ctx.viewer, people, wanted);
    return searched(ctx, rows, wanted, mask, pageSchema(PersonSchema));
  }),

  get("/users", { module: M, permission: USER_READ }, (ctx) => {
    const rows = narrowUsers(ctx.viewer, readableUsers(ctx.viewer), userFilter(ctx.url));
    return list(ctx, rows, pageSchema(UserSchema));
  }),
  writeRoute("post", "/users/search", { module: M, permission: USER_READ }, async (ctx) => {
    const wanted = await readBody(ctx.request, UserSearchSchema);
    const rows = narrowUsers(ctx.viewer, readableUsers(ctx.viewer), wanted);
    return searched(ctx, rows, wanted, (row) => row, pageSchema(UserSchema));
  }),

  /** Names of staff by profile, for their colleagues; nobody else gets a row (D362). */
  get("/staff-names", { module: M }, (ctx) => {
    const { tenantId, personId, permissions } = ctx.viewer;
    const staff = ofTenant(mockDb.roleProfiles, tenantId).filter((row) => row.kind === "staff");
    const isStaff = staff.some((row) => row.personId === personId && row.status === "active");
    const ids = new Set(staffNameFilter(ctx.url).ids);
    const rows = isStaff || permissions.has(USER_READ) ? staff.filter((r) => ids.has(r.id)) : [];
    const people = new Map(ofTenant(mockDb.people, tenantId).map((row) => [row.id, row.legalName]));
    const names = rows.map((r) => ({ staffProfileId: r.id, name: found(people.get(r.personId)) }));
    return list(ctx, names, pageSchema(StaffNameSchema));
  }),

  /** Accounts with a role that staff hold and no staff profile (NEX-786). */
  get("/users/without-staff-profile", { module: M, permission: USER_MANAGE }, (ctx) => {
    const { tenantId } = ctx.viewer;
    const missing = ofTenant(mockDb.users, tenantId).filter(
      (u) => holdsStaffRole(tenantId, u.id) && !hasStaffProfile(tenantId, u.personId),
    );
    return list(ctx, missing, pageSchema(UserSchema));
  }),

  get("/roles", { module: M, permission: "m02.role.manage" }, (ctx) =>
    list(ctx, ofTenant(mockDb.roles, ctx.viewer.tenantId), pageSchema(RoleSchema)),
  ),

  get("/permissions", { module: M, permission: "m02.role.manage" }, (ctx) =>
    list(ctx, mockDb.permissions, pageSchema(PermissionSchema)),
  ),

  get("/role-assignments", { module: M, permission: "m02.role.manage" }, (ctx) => {
    const userIds = param(ctx.url, "userIds")?.split(",");
    const rows = ofTenant(mockDb.roleAssignments, ctx.viewer.tenantId);
    return list(
      ctx,
      userIds ? rows.filter((row) => userIds.includes(row.userId)) : rows,
      pageSchema(RoleAssignmentSchema),
    );
  }),

  get("/sso-providers", { module: M, permission: "m02.sso.manage" }, (ctx) =>
    list(ctx, ofTenant(mockDb.ssoProviders, ctx.viewer.tenantId), pageSchema(SsoProviderSchema)),
  ),

  /** The viewer's own sessions; every session of the tenant with `m02.user.invite`. */
  get("/sessions", { module: M }, (ctx) => {
    const sessions = ofTenant(mockDb.sessions, ctx.viewer.tenantId);
    const visible = ctx.viewer.permissions.has(USER_MANAGE)
      ? sessions
      : sessions.filter((s) => s.userId === ctx.viewer.userId);
    return list(ctx, visible, pageSchema(SessionSchema));
  }),

  ...m02WriteHandlers,
];
