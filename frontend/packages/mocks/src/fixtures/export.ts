import { AUDIT_EVENTS } from "./audit";
import { AI_CREDITS, AI_SETTINGS } from "./ai";
import { ACADEMIC_CALENDARS } from "./calendars";
import { COMPLIANCE_PACKS, CONSENTS, DATA_SUBJECT_REQUESTS, TENANT_COMPLIANCE } from "./compliance";
import { SESSIONS, SSO_PROVIDERS, USERS } from "./identity";
import { PEOPLE } from "./people";
import { PLANS, TENANT_PLANS, USAGE_METERS } from "./plans";
import { ROLE_ASSIGNMENTS } from "./rbac";
import {
  NOTIFICATION_DELIVERIES,
  NOTIFICATION_PREFERENCES,
  NOTIFICATION_TEMPLATES,
} from "./notifications";
import { GUARDIAN_LINKS, ROLE_PROFILES } from "./role-profiles";
import { ACCESS_GRANTS, ACCESS_REQUESTS, BREAK_GLASS_NOTICES, KEY_STATUSES } from "./vault";
import { demoAccessFixtures } from "./stage3-access";
import { withStage4Access } from "./stage4-access";
import { withStage5Access } from "./stage5-access";
import { withStage6Access } from "./stage6-access";
import { withStage10Access } from "./stage10-access";
import { withStage7Access } from "./stage7-access";
import { stage4Fixtures } from "./stage4-data";
import { stage5Fixtures } from "./stage5-data";
import { stage6Fixtures } from "./stage6-data";
import { stage6bFixtures } from "./stage6b-data";
import { stage7Fixtures } from "./stage7-data";
import { FONTS, TEXT_OVERRIDE_REVISIONS, TEXT_OVERRIDES, THEMES } from "./studio";
import { DEVICE_SYNCS, SYNC_CONFLICTS } from "./sync";
import { CAMPUSES, DEMO_TENANTS, GROUPS, INSTITUTIONS } from "./tenants";
import * as S3 from "./stage3-data";

/** Format version of `demo_fixtures.json`; bump when the shape changes so the backend seed can refuse old files. */
export const DEMO_FIXTURES_VERSION = 24;

/**
 * The demo data the backend seed reads, in contract shapes (camelCase): tenancy (NEX-043) plus each tenant's
 * hash-chained audit log in chain order (NEX-044), identity (NEX-045), RBAC and entitlements (NEX-046), vault keys and provider access (NEX-050/051), privacy (NEX-052), themes and fonts (NEX-053), text overrides (NEX-054), plans and usage (NEX-055), notifications (NEX-056), devices (NEX-057), AI settings and credits (NEX-058), and a `tenants` list with each tenant's region.
 */
export function demoFixtures() {
  const access = withStage10Access(
    withStage7Access(withStage6Access(withStage5Access(withStage4Access(demoAccessFixtures())))),
  );
  return {
    version: DEMO_FIXTURES_VERSION,
    tenants: DEMO_TENANTS.map((t) => ({
      id: t.tenantId,
      name: t.name,
      type: t.type,
      region: t.group?.region ?? t.institutions[0]?.region ?? null,
    })),
    groups: GROUPS,
    institutions: INSTITUTIONS,
    campuses: CAMPUSES,
    calendars: ACADEMIC_CALENDARS,
    auditEvents: AUDIT_EVENTS,
    people: PEOPLE,
    users: USERS,
    roleProfiles: ROLE_PROFILES,
    sessions: SESSIONS,
    permissions: access.permissions,
    roles: access.roles,
    roleAssignments: ROLE_ASSIGNMENTS,
    entitlements: access.entitlements,
    guardianLinks: GUARDIAN_LINKS,
    ssoProviders: SSO_PROVIDERS,
    keyStatuses: KEY_STATUSES,
    accessRequests: ACCESS_REQUESTS,
    accessGrants: ACCESS_GRANTS,
    breakGlassNotices: BREAK_GLASS_NOTICES,
    consents: CONSENTS,
    themes: THEMES,
    fonts: FONTS,
    textOverrides: TEXT_OVERRIDES,
    plans: PLANS,
    tenantPlans: Object.entries(TENANT_PLANS).map(([tenantId, planId]) => ({ tenantId, planId })),
    usageMeters: USAGE_METERS,
    notificationTemplates: NOTIFICATION_TEMPLATES,
    notificationDeliveries: NOTIFICATION_DELIVERIES,
    notificationPreferences: NOTIFICATION_PREFERENCES,
    devices: DEVICE_SYNCS,
    syncConflicts: SYNC_CONFLICTS,
    aiSettings: AI_SETTINGS,
    aiCredits: AI_CREDITS,
    textOverrideRevisions: TEXT_OVERRIDE_REVISIONS,
    dataSubjectRequests: DATA_SUBJECT_REQUESTS,
    compliancePacks: COMPLIANCE_PACKS,
    tenantCompliance: Object.entries(TENANT_COMPLIANCE).flatMap(([tenantId, codes]) =>
      codes.map((packCode) => ({ tenantId, packCode })),
    ),
    // Stage 3 demo data (NEX-195, D85): the backend seed writes these rows and seals personal columns.
    ...S3.stage3Fixtures(),
    stage4: { ...stage4Fixtures() },
    stage5: stage5Fixtures(),
    stage6: stage6Fixtures(),
    stage6b: stage6bFixtures(),
    stage7: stage7Fixtures(),
  };
}

/** Stable text (2-space JSON + newline) so the export check can compare files byte for byte. */
export function demoFixturesJson(): string {
  return `${JSON.stringify(demoFixtures(), null, 2)}\n`;
}

/** What each built-in role may do, the same in every institution: for provisioning and upgrades (NEX-784, D285). */
export function systemRoles() {
  const { roles, tenants } = demoFixtures();
  const [first] = tenants;
  return roles
    .filter((role) => role.system && role.tenantId === first?.id)
    .map(({ id, name, allowedScopeKinds, permissions }) => ({
      key: id.slice(id.lastIndexOf("-") + 1),
      name,
      allowedScopeKinds,
      permissions: [...permissions].sort(),
    }));
}

export function systemRolesJson(): string {
  return `${JSON.stringify(systemRoles(), null, 2)}\n`;
}
