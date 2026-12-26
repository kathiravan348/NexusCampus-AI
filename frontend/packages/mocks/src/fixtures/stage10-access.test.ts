import { EntitlementSchema, PermissionSchema, RoleSchema } from "@nexus/contracts";
import {
  isKnownMessageKey,
  LOCALE_CATALOGS,
  MESSAGE_DESCRIPTIONS,
  SOURCE_MESSAGES,
} from "@nexus/i18n/resolve";
import { describe, expect, it } from "vitest";
import { mockDb } from "../db";
import { roleId, SYSTEM_ROLE_KEYS } from "./ids";
import {
  STAGE10_ENTITLEMENTS,
  STAGE10_PERMISSIONS,
  STAGE10_ROLE_PERMISSIONS,
} from "./stage10-access";
import { DEMO_TENANTS } from "./tenants";

const codes = STAGE10_PERMISSIONS.map(({ code }) => code);

describe("Camera access fixtures (D346)", () => {
  it("defines the four approved rights, all sensitive", () => {
    expect(codes).toEqual([
      "m92.cameras.read",
      "m92.cameras.manage",
      "m92.viewers.manage",
      "m92.viewings.read",
    ]);
    for (const row of STAGE10_PERMISSIONS) {
      expect(PermissionSchema.safeParse(row).success, row.code).toBe(true);
      expect(row).toMatchObject({ moduleId: "M92", sensitive: true });
      expect(mockDb.permissions.filter(({ code }) => code === row.code)).toEqual([row]);
    }
  });

  it("gives them to Owner and Administrator only", () => {
    for (const { tenantId } of DEMO_TENANTS) {
      for (const key of SYSTEM_ROLE_KEYS) {
        const role = mockDb.roles.find(({ id }) => id === roleId(tenantId, key))!;
        expect(RoleSchema.safeParse(role).success).toBe(true);
        const held = role.permissions.filter((code) => code.startsWith("m92."));
        expect(held, role.id).toEqual(key === "owner" || key === "admin" ? codes : []);
        expect(held).toEqual([...STAGE10_ROLE_PERMISSIONS[key]]);
      }
    }
  });

  it("switches the module on in every demo tenant", () => {
    expect(STAGE10_ENTITLEMENTS.map(({ tenantId }) => tenantId)).toEqual(
      DEMO_TENANTS.map(({ tenantId }) => tenantId),
    );
    for (const row of STAGE10_ENTITLEMENTS)
      expect(EntitlementSchema.safeParse(row).success).toBe(true);
  });

  it("has English text and descriptions plus Hindi and Tamil translations", () => {
    for (const { descriptionKey: key } of STAGE10_PERMISSIONS) {
      expect(isKnownMessageKey(key), key).toBe(true);
      if (!isKnownMessageKey(key)) continue;
      expect(SOURCE_MESSAGES[key].length, key).toBeLessThanOrEqual(40);
      expect(MESSAGE_DESCRIPTIONS[key], key).toMatch(/^Permission description: .+/);
      expect(LOCALE_CATALOGS["hi"]?.[key]?.trim(), key).toBeTruthy();
      expect(LOCALE_CATALOGS["ta"]?.[key]?.trim(), key).toBeTruthy();
    }
  });
});
