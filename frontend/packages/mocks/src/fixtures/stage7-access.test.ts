import { EntitlementSchema, PermissionSchema, RoleSchema } from "@nexus/contracts";
import {
  isKnownMessageKey,
  LOCALE_CATALOGS,
  MESSAGE_DESCRIPTIONS,
  SOURCE_MESSAGES,
} from "@nexus/i18n/resolve";
import { describe, expect, it } from "vitest";
import { roleId, SYSTEM_ROLE_KEYS, TENANT } from "./ids";
import { demoAccessFixtures } from "./stage3-access";
import { STAGE4_PERMISSIONS, withStage4Access } from "./stage4-access";
import { STAGE5_PERMISSIONS, withStage5Access } from "./stage5-access";
import { STAGE6_PERMISSIONS, withStage6Access } from "./stage6-access";
import {
  stage7AccessFixtures,
  STAGE7_ENTITLEMENTS,
  STAGE7_PERMISSIONS,
  STAGE7_ROLE_PERMISSIONS,
  withStage7Access,
} from "./stage7-access";
import { DEMO_TENANTS } from "./tenants";

const common = ["M74", "M75", "M76", "M77", "M78", "M79", "M82"];
const expectedEntitlements = {
  [TENANT.littleSteps]: common,
  [TENANT.riverside]: [...common, "M73", "M80", "M81"],
  [TENANT.northbridge]: [...common, "M80", "M81"],
  [TENANT.apex]: common,
  [TENANT.harmony]: common,
};
const codes = STAGE7_PERMISSIONS.map(({ code }) => code);

describe("Stage 7 access fixtures (D216)", () => {
  it("defines unique new permission codes for exactly the Stage 7 modules", () => {
    expect(codes).toHaveLength(38);
    expect(codes).toEqual([
      "m73.group.read",
      "m73.catalogue.manage",
      "m73.settings.manage",
      "m73.franchise.manage",
      "m73.comparison.decide",
      "m74.reports.read",
      "m74.reports.manage",
      "m74.reports.run",
      "m74.reports.export",
      "m74.schedules.manage",
      "m74.dashboards.manage",
      "m75.integrations.read",
      "m75.integrations.manage",
      "m75.apiclients.manage",
      "m75.webhooks.manage",
      "m76.marketplace.read",
      "m76.extensions.install",
      "m76.extensions.approve",
      "m77.apps.read",
      "m77.apps.manage",
      "m77.releases.submit",
      "m78.website.read",
      "m78.website.manage",
      "m78.pages.publish",
      "m79.edge.read",
      "m79.edge.manage",
      "m79.enrolment.decide",
      "m79.conflicts.resolve",
      "m80.devices.read",
      "m80.devices.manage",
      "m80.access.read",
      "m80.reader.supervise",
      "m80.energy.decide",
      "m81.sustainability.read",
      "m81.sustainability.manage",
      "m81.reports.approve",
      "m82.trust.read",
      "m82.residency.read",
    ]);
    expect(new Set(codes).size).toBe(codes.length);
    expect(new Set(STAGE7_PERMISSIONS.map(({ moduleId }) => moduleId))).toEqual(
      new Set(Object.values(expectedEntitlements).flat()),
    );
    const priorCodes = new Set(
      [
        ...demoAccessFixtures().permissions,
        ...STAGE4_PERMISSIONS,
        ...STAGE5_PERMISSIONS,
        ...STAGE6_PERMISSIONS,
      ].map(({ code }) => code),
    );
    for (const permission of STAGE7_PERMISSIONS) {
      expect(PermissionSchema.safeParse(permission).error, permission.code).toBeUndefined();
      expect(permission.moduleId).toBe(permission.code.slice(0, 3).toUpperCase());
      expect(priorCodes.has(permission.code), permission.code).toBe(false);
    }
  });

  it("marks exactly the 16 sensitive permissions", () => {
    expect(STAGE7_PERMISSIONS.filter(({ sensitive }) => sensitive).map(({ code }) => code)).toEqual(
      [
        "m73.franchise.manage",
        "m74.reports.export",
        "m74.schedules.manage",
        "m75.integrations.manage",
        "m75.apiclients.manage",
        "m75.webhooks.manage",
        "m76.extensions.install",
        "m76.extensions.approve",
        "m77.releases.submit",
        "m78.pages.publish",
        "m79.edge.manage",
        "m79.enrolment.decide",
        "m79.conflicts.resolve",
        "m80.devices.manage",
        "m80.access.read",
        "m80.reader.supervise",
        "m82.residency.read",
      ],
    );
  });

  it("grants only the specified permissions to each system role", () => {
    // The public trust centre belongs to platform staff (D250, D269).
    expect(codes).not.toContain("m82.status.manage");
    expect(STAGE7_ROLE_PERMISSIONS.owner).toEqual(codes);
    expect(STAGE7_ROLE_PERMISSIONS.admin).toEqual(codes);
    expect(STAGE7_ROLE_PERMISSIONS.teacher).toEqual([
      "m74.reports.read",
      "m74.reports.run",
      "m78.website.read",
      "m82.trust.read",
    ]);
    expect(STAGE7_ROLE_PERMISSIONS.guardian).toEqual(["m82.trust.read"]);
    expect(STAGE7_ROLE_PERMISSIONS.learner).toEqual(["m82.trust.read"]);

    const sensitive = new Set(STAGE7_PERMISSIONS.filter((p) => p.sensitive).map((p) => p.code));
    for (const key of ["teacher", "guardian", "learner"] as const) {
      const grants = STAGE7_ROLE_PERMISSIONS[key];
      expect(
        grants.filter((code) => sensitive.has(code)),
        key,
      ).toEqual([]);
      expect(
        grants.filter((code) =>
          /\.(manage|decide|approve|publish|submit|install|resolve)$/.test(code),
        ),
        key,
      ).toEqual([]);
      expect(
        grants.filter((code) => /^m(73|75|76|79|80)\./.test(code) || code === "m82.residency.read"),
        key,
      ).toEqual([]);
    }
  });

  it("provides only Stage 7 access additions for the existing system roles", () => {
    const { permissions, roles, entitlements } = stage7AccessFixtures();

    expect(permissions).toEqual(STAGE7_PERMISSIONS);
    expect(entitlements).toEqual(STAGE7_ENTITLEMENTS);
    expect(roles).toHaveLength(DEMO_TENANTS.length * SYSTEM_ROLE_KEYS.length);
    for (const { tenantId } of DEMO_TENANTS) {
      for (const key of SYSTEM_ROLE_KEYS) {
        const rolesForKey = roles.filter((role) => role.id === roleId(tenantId, key));
        expect(rolesForKey).toHaveLength(1);
        const [role] = rolesForKey;
        expect(RoleSchema.safeParse(role).error).toBeUndefined();
        expect(role).toMatchObject({
          tenantId,
          system: true,
          permissions: STAGE7_ROLE_PERMISSIONS[key],
        });
      }
    }
  });

  it("appends Stage 7 permissions, system-role grants and entitlements to existing access", () => {
    const earlier = withStage6Access(withStage5Access(withStage4Access(demoAccessFixtures())));
    const merged = withStage7Access(earlier);
    const { roles } = stage7AccessFixtures();

    expect(merged.permissions).toEqual([...earlier.permissions, ...STAGE7_PERMISSIONS]);
    expect(merged.entitlements).toEqual([...earlier.entitlements, ...STAGE7_ENTITLEMENTS]);
    expect(merged.roles).toHaveLength(earlier.roles.length);
    for (const role of earlier.roles) {
      const stage7Role = roles.find(({ id }) => id === role.id);
      expect(merged.roles.find(({ id }) => id === role.id)).toEqual({
        ...role,
        permissions: [...role.permissions, ...(stage7Role?.permissions ?? [])],
      });
    }
  });

  it("entitles each demo tenant to the modules for its type", () => {
    expect(STAGE7_ENTITLEMENTS).toHaveLength(Object.values(expectedEntitlements).flat().length);
    for (const [tenantId, modules] of Object.entries(expectedEntitlements)) {
      const rows = STAGE7_ENTITLEMENTS.filter((entitlement) => entitlement.tenantId === tenantId);
      expect(rows.map(({ moduleId }) => moduleId).sort(), tenantId).toEqual([...modules].sort());
      for (const row of rows) {
        expect(EntitlementSchema.safeParse(row).error).toBeUndefined();
        expect(row).toMatchObject({ source: "plan", enabled: true, expiresAt: null });
      }
    }
  });

  it("has English text and descriptions plus Hindi and Tamil translations", () => {
    const keys = STAGE7_PERMISSIONS.map(({ descriptionKey }) => descriptionKey);

    expect(new Set(keys).size).toBe(keys.length);
    for (const key of keys) {
      expect(isKnownMessageKey(key), key).toBe(true);
      if (isKnownMessageKey(key)) {
        expect(SOURCE_MESSAGES[key].trim(), key).not.toBe("");
        expect(SOURCE_MESSAGES[key].length, key).toBeLessThanOrEqual(40);
        expect(MESSAGE_DESCRIPTIONS[key], key).toMatch(/^Permission description: .+/);
      }
      expect(LOCALE_CATALOGS["hi"]?.[key]?.trim(), key).toBeTruthy();
      expect(LOCALE_CATALOGS["ta"]?.[key]?.trim(), key).toBeTruthy();
    }
  });
});
