import type {
  Entitlement,
  InstitutionType,
  ModuleId,
  Permission,
  PermissionCode,
} from "@nexus/contracts";
import type { MessageKey } from "@nexus/i18n/resolve";
import { roleId, SYSTEM_ROLE_KEYS, type SystemRoleKey } from "./ids";
import { ROLES } from "./rbac";
import { DEMO_TENANTS } from "./tenants";

const perm = (code: PermissionCode, descriptionKey: MessageKey, sensitive = false): Permission => ({
  code,
  moduleId: code.slice(0, 3).toUpperCase(),
  sensitive,
  descriptionKey,
});

export const STAGE7_PERMISSIONS: readonly Permission[] = [
  perm("m73.group.read", "m73.permission.groupRead"),
  perm("m73.catalogue.manage", "m73.permission.catalogueManage"),
  perm("m73.settings.manage", "m73.permission.settingsManage"),
  perm("m73.franchise.manage", "m73.permission.franchiseManage", true),
  perm("m73.comparison.decide", "m73.permission.comparisonDecide"),
  perm("m74.reports.read", "m74.permission.reportsRead"),
  perm("m74.reports.manage", "m74.permission.reportsManage"),
  perm("m74.reports.run", "m74.permission.reportsRun"),
  perm("m74.reports.export", "m74.permission.reportsExport", true),
  perm("m74.schedules.manage", "m74.permission.schedulesManage", true),
  perm("m74.dashboards.manage", "m74.permission.dashboardsManage"),
  perm("m75.integrations.read", "m75.permission.integrationsRead"),
  perm("m75.integrations.manage", "m75.permission.integrationsManage", true),
  perm("m75.apiclients.manage", "m75.permission.apiclientsManage", true),
  perm("m75.webhooks.manage", "m75.permission.webhooksManage", true),
  perm("m76.marketplace.read", "m76.permission.marketplaceRead"),
  perm("m76.extensions.install", "m76.permission.extensionsInstall", true),
  perm("m76.extensions.approve", "m76.permission.extensionsApprove", true),
  perm("m77.apps.read", "m77.permission.appsRead"),
  perm("m77.apps.manage", "m77.permission.appsManage"),
  perm("m77.releases.submit", "m77.permission.releasesSubmit", true),
  perm("m78.website.read", "m78.permission.websiteRead"),
  perm("m78.website.manage", "m78.permission.websiteManage"),
  perm("m78.pages.publish", "m78.permission.pagesPublish", true),
  perm("m79.edge.read", "m79.permission.edgeRead"),
  perm("m79.edge.manage", "m79.permission.edgeManage", true),
  perm("m79.enrolment.decide", "m79.permission.enrolmentDecide", true),
  perm("m79.conflicts.resolve", "m79.permission.conflictsResolve", true),
  perm("m80.devices.read", "m80.permission.devicesRead"),
  perm("m80.devices.manage", "m80.permission.devicesManage", true),
  perm("m80.access.read", "m80.permission.accessRead", true),
  perm("m80.reader.supervise", "m80.permission.readerSupervise", true),
  perm("m80.energy.decide", "m80.permission.energyDecide"),
  perm("m81.sustainability.read", "m81.permission.sustainabilityRead"),
  perm("m81.sustainability.manage", "m81.permission.sustainabilityManage"),
  perm("m81.reports.approve", "m81.permission.reportsApprove"),
  perm("m82.trust.read", "m82.permission.trustRead"),
  perm("m82.residency.read", "m82.permission.residencyRead", true),
];

const all = STAGE7_PERMISSIONS.map(({ code }) => code);

/**
 * Group, integration, extension, Edge, device and residency rights are owner/admin only among system roles
 * (D216 rules 1, 4, 5, 9, 10). Named restricted roles are custom roles. Reports run with the viewer's own
 * permissions and row filters (D216 rule 3); m74.reports.run grants no data by itself.
 */
export const STAGE7_ROLE_PERMISSIONS: Readonly<Record<SystemRoleKey, readonly PermissionCode[]>> = {
  owner: all,
  admin: all,
  teacher: ["m74.reports.read", "m74.reports.run", "m78.website.read", "m82.trust.read"],
  guardian: ["m82.trust.read"],
  learner: ["m82.trust.read"],
};

// Availability follows the Types column in docs/MODULES.md. Riverside's group runs a K12 school.
const allTypes: readonly ModuleId[] = ["M74", "M75", "M76", "M77", "M78", "M79", "M82"];

const byType: Readonly<Record<InstitutionType, readonly ModuleId[]>> = {
  ey: [],
  k12: ["M80", "M81"],
  he: ["M80", "M81"],
  voc: [],
  tp: [],
  sk: [],
  onl: [],
  grp: ["M73", "M80", "M81"],
};

export const STAGE7_ENTITLEMENTS: readonly Entitlement[] = DEMO_TENANTS.flatMap(
  ({ tenantId, type }) =>
    [...allTypes, ...byType[type]].map((moduleId) => ({
      tenantId,
      moduleId,
      enabled: true,
      source: "plan",
      expiresAt: null,
    })),
);

/** Append Stage 7 permissions, system-role grants and entitlements to existing mock access. */
export function withStage7Access<
  A extends {
    permissions: readonly Permission[];
    roles: readonly (typeof ROLES)[number][];
    entitlements: readonly Entitlement[];
  },
>(access: A) {
  const stage7 = stage7AccessFixtures();
  const grants = new Map(stage7.roles.map((role) => [role.id, role.permissions]));
  return {
    permissions: [...access.permissions, ...stage7.permissions],
    roles: access.roles.map((role) => ({
      ...role,
      permissions: [...role.permissions, ...(grants.get(role.id) ?? [])],
    })),
    entitlements: [...access.entitlements, ...stage7.entitlements],
  };
}

/** Stage 7 access additions for the mock database. Roles carry only their Stage 7 grants. */
export function stage7AccessFixtures() {
  return {
    permissions: [...STAGE7_PERMISSIONS],
    roles: ROLES.flatMap((role) => {
      const key = SYSTEM_ROLE_KEYS.find((key) => role.id === roleId(role.tenantId, key));
      return role.system && key
        ? [{ ...role, permissions: [...STAGE7_ROLE_PERMISSIONS[key]] }]
        : [];
    }),
    entitlements: [...STAGE7_ENTITLEMENTS],
  };
}
