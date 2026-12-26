import type { Entitlement, Permission, PermissionCode } from "@nexus/contracts";
import type { MessageKey } from "@nexus/i18n/resolve";
import { roleId, SYSTEM_ROLE_KEYS, type SystemRoleKey } from "./ids";
import { ROLES } from "./rbac";
import { DEMO_TENANTS } from "./tenants";

/** Every camera right is sensitive: provider staff and API clients never hold one (D346). */
const perm = (code: PermissionCode, descriptionKey: MessageKey): Permission => ({
  code,
  moduleId: "M92",
  sensitive: true,
  descriptionKey,
});

export const STAGE10_PERMISSIONS: readonly Permission[] = [
  perm("m92.cameras.read", "m92.permission.camerasRead"),
  perm("m92.cameras.manage", "m92.permission.camerasManage"),
  perm("m92.viewers.manage", "m92.permission.viewersManage"),
  perm("m92.viewings.read", "m92.permission.viewingsRead"),
];

const all = STAGE10_PERMISSIONS.map(({ code }) => code);

/** None of these rights lets its holder watch: each viewer is chosen by name (D346). */
export const STAGE10_ROLE_PERMISSIONS: Readonly<Record<SystemRoleKey, readonly PermissionCode[]>> =
  { owner: all, admin: all, teacher: [], guardian: [], learner: [] };

export const STAGE10_ENTITLEMENTS: readonly Entitlement[] = DEMO_TENANTS.map(({ tenantId }) => ({
  tenantId,
  moduleId: "M92",
  enabled: true,
  source: "plan",
  expiresAt: null,
}));

/** Append the camera rights, system-role grants and entitlements to existing mock access. */
export function withStage10Access<
  A extends {
    permissions: readonly Permission[];
    roles: readonly (typeof ROLES)[number][];
    entitlements: readonly Entitlement[];
  },
>(access: A) {
  const grants = new Map<string, readonly PermissionCode[]>(
    ROLES.flatMap((role) => {
      const key = SYSTEM_ROLE_KEYS.find((item) => role.id === roleId(role.tenantId, item));
      return role.system && key ? [[role.id, STAGE10_ROLE_PERMISSIONS[key]] as const] : [];
    }),
  );
  return {
    permissions: [...access.permissions, ...STAGE10_PERMISSIONS],
    roles: access.roles.map((role) => ({
      ...role,
      permissions: [...role.permissions, ...(grants.get(role.id) ?? [])],
    })),
    entitlements: [...access.entitlements, ...STAGE10_ENTITLEMENTS],
  };
}
