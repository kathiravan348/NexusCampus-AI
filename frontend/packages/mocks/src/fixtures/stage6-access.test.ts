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
import { STAGE5_PERMISSIONS } from "./stage5-access";
import {
  stage6AccessFixtures,
  STAGE6_ENTITLEMENTS,
  STAGE6_PERMISSIONS,
  STAGE6_ROLE_PERMISSIONS,
  withStage6Access,
} from "./stage6-access";
import { DEMO_TENANTS } from "./tenants";

const common = ["M54", "M55", "M60", "M61", "M62", "M64", "M85"];
const expectedEntitlements = {
  [TENANT.littleSteps]: [...common, "M52", "M66"],
  [TENANT.riverside]: [...common, "M52", "M53", "M56", "M65", "M66", "M67", "M69", "M70"],
  [TENANT.northbridge]: [...common, "M52", "M53", "M56", "M65", "M67", "M68", "M69", "M70"],
  [TENANT.apex]: common,
  [TENANT.harmony]: [...common, "M65"],
};
const codes = STAGE6_PERMISSIONS.map(({ code }) => code);
/** D192 rule 2: only owner and admin among the system roles. */
const restricted = codes.filter(
  (code) =>
    code.startsWith("m61.") ||
    code === "m62.behaviour.read" ||
    code === "m62.counselling.manage" ||
    code === "m62.safeguarding.manage" ||
    code === "m65.fitness.record" ||
    code.startsWith("m69.") ||
    code.startsWith("m70."),
);

describe("Stage 6 access fixtures (D192)", () => {
  it("defines unique new permission codes for exactly the Stage 6 modules", () => {
    const stage6Modules = new Set(Object.values(expectedEntitlements).flat());
    const priorCodes = new Set(
      [...demoAccessFixtures().permissions, ...STAGE4_PERMISSIONS, ...STAGE5_PERMISSIONS].map(
        ({ code }) => code,
      ),
    );

    expect(codes).toHaveLength(62);
    expect(new Set(codes).size).toBe(codes.length);
    expect(new Set(STAGE6_PERMISSIONS.map(({ moduleId }) => moduleId))).toEqual(stage6Modules);
    for (const permission of STAGE6_PERMISSIONS) {
      expect(PermissionSchema.safeParse(permission).error, permission.code).toBeUndefined();
      expect(permission.moduleId).toBe(permission.code.slice(0, 3).toUpperCase());
      expect(priorCodes.has(permission.code), permission.code).toBe(false);
    }
  });

  it("marks children's safety, health, wellbeing, money and personal records as sensitive", () => {
    expect(STAGE6_PERMISSIONS.filter(({ sensitive }) => sensitive).map(({ code }) => code)).toEqual(
      [
        "m52.boarding.record",
        "m52.attendance.take",
        "m52.leader.mark",
        "m56.wallet.read",
        "m56.wallet.topup",
        "m56.wallet.manage",
        "m56.limit.set",
        "m60.gate.record",
        "m60.pickup.verify",
        "m61.health.read",
        "m61.health.record",
        "m61.medication.administer",
        "m62.behaviour.read",
        "m62.behaviour.record",
        "m62.counselling.manage",
        "m62.safeguarding.manage",
        "m65.fitness.record",
        "m66.consent.give",
        "m66.rollcall.record",
        "m69.international.read",
        "m69.international.manage",
        "m70.alumni.read",
        "m70.alumni.manage",
        "m70.donation.manage",
        "m85.muster.record",
      ],
    );
  });

  it("grants only defined permissions and keeps restricted records to owner and admin", () => {
    for (const [key, grants] of Object.entries(STAGE6_ROLE_PERMISSIONS)) {
      expect(new Set(grants).size, key).toBe(grants.length);
      expect(
        grants.every((code) => codes.includes(code)),
        key,
      ).toBe(true);
      if (key === "owner" || key === "admin") {
        expect(grants, key).toEqual(codes);
      } else {
        expect(
          grants.filter((code) => restricted.includes(code)),
          key,
        ).toEqual([]);
        expect(
          grants.filter((code) => code.endsWith(".manage") || code.endsWith(".pos.sell")),
          key,
        ).toEqual([]);
      }
    }
    const family = [...STAGE6_ROLE_PERMISSIONS.guardian, ...STAGE6_ROLE_PERMISSIONS.learner];
    const sensitive = new Set(STAGE6_PERMISSIONS.filter((p) => p.sensitive).map((p) => p.code));
    expect(
      family.filter(
        (code) => sensitive.has(code) && !code.startsWith("m56.") && code !== "m66.consent.give",
      ),
    ).toEqual([]);
    expect(STAGE6_ROLE_PERMISSIONS.learner).not.toContain("m56.wallet.topup");
    expect(STAGE6_ROLE_PERMISSIONS.learner).not.toContain("m56.limit.set");
    expect(STAGE6_ROLE_PERMISSIONS.teacher).toHaveLength(18);
    expect(STAGE6_ROLE_PERMISSIONS.guardian).toHaveLength(15);
    expect(STAGE6_ROLE_PERMISSIONS.learner).toHaveLength(16);
  });

  it("provides only Stage 6 access additions for the existing system roles", () => {
    const { permissions, roles, entitlements } = stage6AccessFixtures();

    expect(permissions).toEqual(STAGE6_PERMISSIONS);
    expect(entitlements).toEqual(STAGE6_ENTITLEMENTS);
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
          permissions: STAGE6_ROLE_PERMISSIONS[key],
        });
      }
    }
  });

  it("appends Stage 6 permissions, system-role grants and entitlements to existing access", () => {
    const earlier = demoAccessFixtures();
    const merged = withStage6Access(earlier);
    const { roles } = stage6AccessFixtures();

    expect(merged.permissions).toEqual([...earlier.permissions, ...STAGE6_PERMISSIONS]);
    expect(merged.entitlements).toEqual([...earlier.entitlements, ...STAGE6_ENTITLEMENTS]);
    expect(merged.roles).toHaveLength(earlier.roles.length);
    for (const role of earlier.roles) {
      const stage6Role = roles.find(({ id }) => id === role.id);
      expect(merged.roles.find(({ id }) => id === role.id)).toEqual({
        ...role,
        permissions: [...role.permissions, ...(stage6Role?.permissions ?? [])],
      });
    }
  });

  it("entitles each demo tenant to the modules for its type", () => {
    expect(STAGE6_ENTITLEMENTS).toHaveLength(Object.values(expectedEntitlements).flat().length);
    for (const [tenantId, modules] of Object.entries(expectedEntitlements)) {
      const rows = STAGE6_ENTITLEMENTS.filter((entitlement) => entitlement.tenantId === tenantId);
      expect(rows.map(({ moduleId }) => moduleId).sort(), tenantId).toEqual([...modules].sort());
      for (const row of rows) {
        expect(EntitlementSchema.safeParse(row).error).toBeUndefined();
        expect(row).toMatchObject({ source: "plan", enabled: true, expiresAt: null });
      }
    }
  });

  it("has English text and descriptions plus Hindi and Tamil translations", () => {
    const keys = STAGE6_PERMISSIONS.map(({ descriptionKey }) => descriptionKey);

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
