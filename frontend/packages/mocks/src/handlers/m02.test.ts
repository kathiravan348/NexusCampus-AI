import {
  RoleProfileSchema,
  RoleSchema,
  SessionSchema,
  SsoProviderSchema,
  InvitedUserSchema,
  UserSchema,
  pageSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER, ofTenant } from "../context";
import { mockDb, resetMockDb } from "../db";
import { CAMPUS, INSTITUTION, TENANT, USER, PERSON, roleId } from "../fixtures";
import { server } from "../node";

const BASE = "http://localhost/api/v1";
type As = { tenant: string; user: string };
const LS_ADMIN: As = { tenant: TENANT.littleSteps, user: USER.lsPriya };
const LS_TEACHER: As = { tenant: TENANT.littleSteps, user: USER.lsArjun };

function call(method: string, path: string, body?: unknown, as: As = LS_ADMIN) {
  return fetch(`${BASE}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      [MOCK_HEADER.tenant]: as.tenant,
      [MOCK_HEADER.user]: as.user,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

const auditCount = () => ofTenant(mockDb.auditEvents, TENANT.littleSteps).length;
const teacherRole = roleId(TENANT.littleSteps, "teacher");
const campusScope = { kind: "campus", targetId: CAMPUS.littleSteps };

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("m02 write handlers", () => {
  it("refuses misdirected or premature learner invitations", async () => {
    const p = mockDb.people.find((row) => row.id === PERSON.lsRohan)!;
    p.email = "student795@example.edu";
    const data = {
      personId: p.id,
      email: p.email,
      legalName: p.legalName,
      roleId: roleId(TENANT.littleSteps, "learner"),
      scope: { kind: "own", targetId: null },
    };
    const post = (body: unknown) => call("POST", "/users/invite", body);
    expect((await post({ ...data, email: "other795@example.edu" })).status).toBe(400);
    expect((await post({ ...data, roleId: roleId(TENANT.littleSteps, "guardian") })).status).toBe(
      404,
    );
    const profile = mockDb.roleProfiles.find((row) => row.personId === p.id)!;
    mockDb.liveAt[profile.institutionId] = null;
    expect((await post(data)).status).toBe(409);
    expect(mockDb.users.some((u) => u.personId === p.id)).toBe(false);
  });
  it("invites a user as invited, with a role assignment and an audit event", async () => {
    const before = auditCount();
    const res = await call("POST", "/users/invite", {
      legalName: "Neha Kapoor",
      email: "Neha.Kapoor@littlesteps.example.in",
      roleId: teacherRole,
      scope: campusScope,
    });
    expect(res.status).toBe(201);
    const user = InvitedUserSchema.parse(await res.json());
    expect(user.status).toBe("invited");
    expect(user.email).toBe("neha.kapoor@littlesteps.example.in");
    expect(mockDb.roleAssignments.some((a) => a.userId === user.id)).toBe(true);
    expect(auditCount()).toBe(before + 1);
  });

  it("rejects a duplicate email (409) and a scope the role does not allow (400)", async () => {
    const existing = mockDb.users.find((u) => u.id === USER.lsArjun)!.email;
    const dup = await call("POST", "/users/invite", {
      legalName: "Someone",
      email: existing.toUpperCase(),
      roleId: teacherRole,
      scope: campusScope,
    });
    expect(dup.status).toBe(409);
    const badScope = await call("POST", "/role-assignments", {
      userId: USER.lsArjun,
      roleId: roleId(TENANT.littleSteps, "guardian"),
      scope: campusScope,
      effectiveFrom: "2026-09-01",
      effectiveTo: null,
    });
    expect(badScope.status).toBe(400);
  });

  it("creates and edits a custom role; system roles are read-only (409)", async () => {
    const res = await call("POST", "/roles", {
      name: "Front desk",
      permissions: ["m01.institution.read"],
      allowedScopeKinds: ["campus"],
    });
    expect(res.status).toBe(201);
    const role = RoleSchema.parse(await res.json());
    const edit = await call("PUT", `/roles/${role.id}`, {
      name: "Front desk",
      permissions: ["m01.institution.read", "m02.user.read"],
      allowedScopeKinds: ["campus"],
    });
    expect(RoleSchema.parse(await edit.json()).permissions).toContain("m02.user.read");
    const system = await call("PUT", `/roles/${teacherRole}`, {
      name: "Teacher",
      permissions: ["m01.institution.read"],
      allowedScopeKinds: ["campus"],
    });
    expect(system.status).toBe(409);
  });

  it("assigns a role and blocks removing your own last admin role", async () => {
    const res = await call("POST", "/role-assignments", {
      userId: USER.lsSunita,
      roleId: teacherRole,
      scope: { kind: "institution", targetId: INSTITUTION.littleSteps },
      effectiveFrom: "2026-09-01",
      effectiveTo: null,
    });
    expect(res.status).toBe(201);
    // Priya has owner + admin: removing one is fine, removing the last one is not.
    expect((await call("DELETE", "/role-assignments/ra-ls-priya-owner")).status).toBe(204);
    expect((await call("DELETE", "/role-assignments/ra-ls-priya-admin")).status).toBe(409);
  });

  it("never lets a campus administrator give or take more than they hold (403)", async () => {
    const institutionScope = { kind: "institution", targetId: INSTITUTION.littleSteps };
    const invite = (email: string, role: "owner" | "admin", scope: object, as?: As) =>
      call(
        "POST",
        "/users/invite",
        { legalName: "Test Person", email, roleId: roleId(TENANT.littleSteps, role), scope },
        as,
      );
    const made = InvitedUserSchema.parse(
      await (await invite("campus.admin@example.org", "admin", campusScope)).json(),
    );
    mockDb.users.find((u) => u.id === made.id)!.status = "active";
    const me: As = { tenant: TENANT.littleSteps, user: made.id };
    const assign = (role: "owner" | "admin", scope: object) =>
      call(
        "POST",
        "/role-assignments",
        {
          userId: me.user,
          roleId: roleId(TENANT.littleSteps, role),
          scope,
          effectiveFrom: "2026-09-01",
          effectiveTo: null,
        },
        me,
      );

    expect((await invite("a@example.org", "owner", institutionScope, me)).status).toBe(403);
    expect((await assign("owner", institutionScope)).status).toBe(403);
    expect((await assign("admin", institutionScope)).status).toBe(403);
    expect((await invite("b@example.org", "admin", campusScope, me)).status).toBe(201);
    const role = (permissions: string[]) => ({
      name: "Desk",
      permissions,
      allowedScopeKinds: ["campus"],
    });
    expect((await call("POST", "/roles", role(["m83.grant.approve"]), me)).status).toBe(403);
    expect((await call("POST", "/roles", role(["m02.user.read"]), me)).status).toBe(201);
    const status = { status: "suspended" };
    expect((await call("PUT", `/users/${USER.lsPriya}/status`, status, me)).status).toBe(403);
    expect((await call("PUT", `/users/${USER.lsArjun}/status`, status, me)).status).toBe(200);
    const owner = "/role-assignments/ra-ls-priya-owner";
    expect((await call("DELETE", owner, undefined, me)).status).toBe(403);
    expect((await call("DELETE", "/sessions/ses-ls-priya-1", undefined, me)).status).toBe(403);
    const sso = {
      institutionId: null,
      protocol: "oidc",
      name: "Campus",
      issuerUrl: "https://accounts.example.com",
      clientId: "x",
      domains: ["littlesteps.example.in"],
      scimEnabled: false,
      enabled: true,
    };
    expect((await call("POST", "/sso-providers", sso, me)).status).toBe(403);
  });

  it("suspends and reactivates others but never yourself", async () => {
    const suspend = await call("PUT", `/users/${USER.lsArjun}/status`, { status: "suspended" });
    expect(UserSchema.parse(await suspend.json()).status).toBe("suspended");
    const self = await call("PUT", `/users/${USER.lsPriya}/status`, { status: "suspended" });
    expect(self.status).toBe(409);
  });

  it("adds a staff profile with an invite or later, once, and only for staff at an allowed place", async () => {
    const place = {
      institutionId: INSTITUTION.littleSteps,
      campusId: CAMPUS.littleSteps,
      effectiveFrom: "2026-06-01",
    };
    const invite = {
      legalName: "Test Staff",
      email: "test.staff@example.org",
      roleId: teacherRole,
      scope: { kind: "campus", targetId: CAMPUS.littleSteps },
    };
    const missing = async () => {
      const res = await call("GET", "/users/without-staff-profile");
      return pageSchema(UserSchema)
        .parse(await res.json())
        .items.map((u) => u.email);
    };
    expect(await missing()).toEqual([]);
    expect((await call("POST", "/users/invite", { ...invite, staffProfile: place })).status).toBe(
      201,
    );
    expect(await missing()).toEqual([]);
    const res = await call("POST", "/users/invite", { ...invite, email: "later@example.org" });
    const user = InvitedUserSchema.parse(await res.json());
    expect(await missing()).toEqual(["later@example.org"]);

    const path = `/users/${user.id}/staff-profile`;
    const other = { ...place, institutionId: INSTITUTION.riversideSchool };
    expect((await call("POST", path, other)).status).toBe(404);
    expect((await call("POST", path, { ...place, campusId: "nope" })).status).toBe(404);
    expect((await call("POST", path, { ...place, effectiveFrom: "soon" })).status).toBe(400);
    expect((await call("POST", path, place, LS_TEACHER)).status).toBe(403);
    expect((await call("POST", `/users/${USER.lsSunita}/staff-profile`, place)).status).toBe(409);
    const added = await call("POST", path, place);
    expect(added.status).toBe(201);
    expect(RoleProfileSchema.parse(await added.json()).personId).toBe(user.personId);
    expect((await call("POST", path, place)).status).toBe(409);
    expect(await missing()).toEqual([]);

    const guardian = await call("POST", "/users/invite", {
      ...invite,
      email: "guardian@example.org",
      roleId: roleId(TENANT.littleSteps, "guardian"),
      scope: { kind: "own", targetId: null },
      staffProfile: place,
    });
    expect(guardian.status).toBe(400);
  });

  it("revokes a session; a teacher cannot manage users (403)", async () => {
    const res = await call("DELETE", "/sessions/ses-ls-priya-1");
    expect(SessionSchema.parse(await res.json()).revokedAt).not.toBeNull();
    const forbidden = await call(
      "PUT",
      `/users/${USER.lsSunita}/status`,
      { status: "suspended" },
      LS_TEACHER,
    );
    expect(forbidden.status).toBe(403);
  });

  it("saves an SSO provider over https and rejects http:// issuers", async () => {
    const body = {
      institutionId: null,
      protocol: "oidc",
      name: "Little Steps Google",
      issuerUrl: "https://accounts.example.com",
      clientId: "ls-client",
      domains: ["littlesteps.example.in"],
      scimEnabled: false,
      enabled: true,
    };
    const res = await call("POST", "/sso-providers", body);
    expect(res.status).toBe(201);
    expect(SsoProviderSchema.parse(await res.json()).name).toBe("Little Steps Google");
    const bad = await call("POST", "/sso-providers", { ...body, issuerUrl: "http://x.example" });
    expect(bad.status).toBe(400);
  });
});
