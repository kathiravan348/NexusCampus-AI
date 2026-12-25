import {
  PermissionCodeSchema,
  PermissionSchema,
  PersonSchema,
  RoleAssignmentSchema,
  RoleProfileSchema,
  RoleSchema,
  SessionSchema,
  SsoProviderSchema,
  UserSchema,
  pageSchema,
} from "@nexus/contracts";
import { z } from "zod";
import { READ_RESTRICTED, familyOf, maskPerson, ofTenant } from "../context";
import { mockDb } from "../db";
import { familyPeopleAt, peopleAt } from "./peopleReach";
import { found, get, list, ok } from "./route";
import { hasStaffProfile, holdsStaffRole } from "./m02Store";
import { m02WriteHandlers } from "./m02Writes";

const M = "M02";
const USER_READ = "m02.user.read";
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
    const people = ofTenant(mockDb.people, ctx.viewer.tenantId);
    const family = familyOf(ctx.viewer);
    const reach = ctx.viewer.permissions.has(USER_READ) ? peopleAt(ctx.viewer, USER_READ) : family;
    const openTo = new Set([...family, ...familyPeopleAt(ctx.viewer, READ_RESTRICTED)]);
    return list(
      ctx,
      people.filter((p) => reach.has(p.id)).map((p) => maskPerson(p, openTo)),
      pageSchema(PersonSchema),
    );
  }),

  get("/users", { module: M, permission: USER_READ }, (ctx) => {
    const reach = peopleAt(ctx.viewer, USER_READ);
    const users = ofTenant(mockDb.users, ctx.viewer.tenantId);
    return list(
      ctx,
      users.filter((row) => reach.has(row.personId)),
      pageSchema(UserSchema),
    );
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

  get("/role-assignments", { module: M, permission: "m02.role.manage" }, (ctx) =>
    list(
      ctx,
      ofTenant(mockDb.roleAssignments, ctx.viewer.tenantId),
      pageSchema(RoleAssignmentSchema),
    ),
  ),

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
