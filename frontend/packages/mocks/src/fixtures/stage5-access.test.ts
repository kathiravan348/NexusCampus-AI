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
import { STAGE4_PERMISSIONS } from "./stage4-access";
import {
  stage5AccessFixtures,
  STAGE5_ENTITLEMENTS,
  STAGE5_PERMISSIONS,
  STAGE5_ROLE_PERMISSIONS,
  withStage5Access,
} from "./stage5-access";
import { DEMO_TENANTS } from "./tenants";

const common = ["M47", "M48", "M49", "M50", "M57", "M58", "M59", "M63", "M88"];
const expectedEntitlements = {
  [TENANT.littleSteps]: common,
  [TENANT.riverside]: [...common, "M87", "M90"],
  [TENANT.northbridge]: [...common, "M51", "M71", "M72", "M87", "M89", "M90"],
  [TENANT.apex]: [...common, "M87"],
  [TENANT.harmony]: common,
};
const codes = STAGE5_PERMISSIONS.map(({ code }) => code);

describe("Stage 5 access fixtures (D140)", () => {
  it("defines unique new permission codes for exactly the Stage 5 modules", () => {
    const stage5Modules = new Set(Object.values(expectedEntitlements).flat());
    const priorCodes = new Set(
      [...demoAccessFixtures().permissions, ...STAGE4_PERMISSIONS].map(({ code }) => code),
    );

    expect(codes).toHaveLength(54);
    expect(new Set(codes).size).toBe(codes.length);
    expect(new Set(STAGE5_PERMISSIONS.map(({ moduleId }) => moduleId))).toEqual(stage5Modules);
    for (const permission of STAGE5_PERMISSIONS) {
      expect(PermissionSchema.safeParse(permission).error, permission.code).toBeUndefined();
      expect(permission.moduleId).toBe(permission.code.slice(0, 3).toUpperCase());
      expect(priorCodes.has(permission.code), permission.code).toBe(false);
    }
  });

  it("marks the restricted permissions as sensitive", () => {
    expect(STAGE5_PERMISSIONS.filter(({ sensitive }) => sensitive).map(({ code }) => code)).toEqual(
      [
        "m47.staff.read",
        "m47.staff.manage",
        "m47.recruitment.read",
        "m47.recruitment.manage",
        "m47.screening.decide",
        "m48.payroll.read",
        "m48.payroll.run",
        "m48.payslip.read",
        "m48.filing.manage",
        "m49.leave.request",
        "m49.leave.approve",
        "m50.appraisal.read",
        "m50.appraisal.manage",
        "m50.observation.record",
        "m63.ticket.read",
        "m63.ticket.create",
        "m63.ticket.manage",
        "m87.aid.read",
        "m87.application.submit",
        "m87.aid.manage",
        "m88.archive.read",
        "m88.archive.manage",
      ],
    );
  });

  it("grants only defined permissions and reserves privileged grants for owner and admin", () => {
    const privileged = codes.filter(
      (code) =>
        code.startsWith("m47.") ||
        (code.startsWith("m48.") && code !== "m48.payslip.read") ||
        code.startsWith("m87.aid.") ||
        code.startsWith("m88."),
    );
    for (const [key, grants] of Object.entries(STAGE5_ROLE_PERMISSIONS)) {
      expect(new Set(grants).size, key).toBe(grants.length);
      expect(
        grants.every((code) => codes.includes(code)),
        key,
      ).toBe(true);
      if (key === "owner" || key === "admin") {
        expect(grants, key).toEqual(codes);
      } else {
        expect(
          grants.some((code) => privileged.includes(code)),
          key,
        ).toBe(false);
      }
    }

    expect(STAGE5_ROLE_PERMISSIONS.teacher).toEqual([
      "m48.payslip.read",
      "m49.attendance.read",
      "m49.attendance.clock",
      "m49.leave.request",
      "m50.appraisal.read",
      "m50.observation.record",
      "m50.pd.read",
      "m51.cover.read",
      "m57.inventory.read",
      "m57.stockcount.record",
      "m58.procurement.read",
      "m58.requisition.create",
      "m59.booking.read",
      "m59.booking.create",
      "m59.ticket.create",
      "m63.ticket.read",
      "m63.ticket.create",
      "m71.research.read",
      "m72.accreditation.read",
      "m89.lab.read",
      "m89.lab.record",
      "m89.signoff.record",
      "m90.governance.read",
      "m90.policy.read",
      "m90.policy.acknowledge",
    ]);
    expect(STAGE5_ROLE_PERMISSIONS.guardian).toEqual([
      "m63.ticket.read",
      "m63.ticket.create",
      "m87.application.submit",
      "m90.policy.read",
    ]);
    expect(STAGE5_ROLE_PERMISSIONS.learner).toEqual([
      "m59.booking.read",
      "m63.ticket.read",
      "m63.ticket.create",
      "m87.application.submit",
      "m90.policy.read",
      "m90.policy.acknowledge",
    ]);
  });

  it("provides only Stage 5 access additions for the existing system roles", () => {
    const { permissions, roles, entitlements } = stage5AccessFixtures();

    expect(permissions).toEqual(STAGE5_PERMISSIONS);
    expect(entitlements).toEqual(STAGE5_ENTITLEMENTS);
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
          permissions: STAGE5_ROLE_PERMISSIONS[key],
        });
      }
    }
  });

  it("appends Stage 5 permissions, system-role grants and entitlements to existing access", () => {
    const earlier = demoAccessFixtures();
    const merged = withStage5Access(earlier);
    const { roles } = stage5AccessFixtures();

    expect(merged.permissions).toEqual([...earlier.permissions, ...STAGE5_PERMISSIONS]);
    expect(merged.entitlements).toEqual([...earlier.entitlements, ...STAGE5_ENTITLEMENTS]);
    expect(merged.roles).toHaveLength(earlier.roles.length);
    for (const role of earlier.roles) {
      const stage5Role = roles.find(({ id }) => id === role.id);
      expect(merged.roles.find(({ id }) => id === role.id)).toEqual({
        ...role,
        permissions: [...role.permissions, ...(stage5Role?.permissions ?? [])],
      });
    }
  });

  it("entitles each demo tenant to the modules for its type", () => {
    expect(STAGE5_ENTITLEMENTS).toHaveLength(Object.values(expectedEntitlements).flat().length);
    for (const [tenantId, modules] of Object.entries(expectedEntitlements)) {
      const rows = STAGE5_ENTITLEMENTS.filter((entitlement) => entitlement.tenantId === tenantId);
      expect(rows.map(({ moduleId }) => moduleId).sort(), tenantId).toEqual([...modules].sort());
      for (const row of rows) {
        expect(EntitlementSchema.safeParse(row).error).toBeUndefined();
        expect(row).toMatchObject({ source: "plan", enabled: true, expiresAt: null });
      }
    }
  });

  it("has English text and descriptions plus Hindi and Tamil translations", () => {
    const keys = STAGE5_PERMISSIONS.map(({ descriptionKey }) => descriptionKey);

    expect(new Set(keys).size).toBe(keys.length);
    for (const key of keys) {
      expect(isKnownMessageKey(key), key).toBe(true);
      if (isKnownMessageKey(key)) {
        expect(SOURCE_MESSAGES[key].trim(), key).not.toBe("");
        expect(MESSAGE_DESCRIPTIONS[key].trim(), key).not.toBe("");
      }
      expect(LOCALE_CATALOGS["hi"]?.[key]?.trim(), key).toBeTruthy();
      expect(LOCALE_CATALOGS["ta"]?.[key]?.trim(), key).toBeTruthy();
    }
  });
});
