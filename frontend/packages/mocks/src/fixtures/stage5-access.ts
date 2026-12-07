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

export const STAGE5_PERMISSIONS: readonly Permission[] = [
  perm("m47.staff.read", "m47.permission.staffRead", true),
  perm("m47.staff.manage", "m47.permission.staffManage", true),
  perm("m47.recruitment.read", "m47.permission.recruitmentRead", true),
  perm("m47.recruitment.manage", "m47.permission.recruitmentManage", true),
  perm("m47.screening.decide", "m47.permission.screeningDecide", true),
  perm("m48.payroll.read", "m48.permission.payrollRead", true),
  perm("m48.payroll.run", "m48.permission.payrollRun", true),
  perm("m48.payslip.read", "m48.permission.payslipRead", true),
  perm("m48.filing.manage", "m48.permission.filingManage", true),
  perm("m49.attendance.read", "m49.permission.attendanceRead"),
  perm("m49.attendance.clock", "m49.permission.attendanceClock"),
  perm("m49.leave.request", "m49.permission.leaveRequest", true),
  perm("m49.leave.approve", "m49.permission.leaveApprove", true),
  perm("m49.policy.manage", "m49.permission.policyManage"),
  perm("m50.appraisal.read", "m50.permission.appraisalRead", true),
  perm("m50.appraisal.manage", "m50.permission.appraisalManage", true),
  perm("m50.observation.record", "m50.permission.observationRecord", true),
  perm("m50.pd.read", "m50.permission.pdRead"),
  perm("m51.cover.read", "m51.permission.coverRead"),
  perm("m51.cover.manage", "m51.permission.coverManage"),
  perm("m57.inventory.read", "m57.permission.inventoryRead"),
  perm("m57.inventory.manage", "m57.permission.inventoryManage"),
  perm("m57.stockcount.record", "m57.permission.stockcountRecord"),
  perm("m58.procurement.read", "m58.permission.procurementRead"),
  perm("m58.requisition.create", "m58.permission.requisitionCreate"),
  perm("m58.procurement.manage", "m58.permission.procurementManage"),
  perm("m58.invoice.match", "m58.permission.invoiceMatch"),
  perm("m59.booking.read", "m59.permission.bookingRead"),
  perm("m59.booking.create", "m59.permission.bookingCreate"),
  perm("m59.ticket.create", "m59.permission.ticketCreate"),
  perm("m59.facility.manage", "m59.permission.facilityManage"),
  perm("m63.ticket.read", "m63.permission.ticketRead", true),
  perm("m63.ticket.create", "m63.permission.ticketCreate", true),
  perm("m63.ticket.manage", "m63.permission.ticketManage", true),
  perm("m71.research.read", "m71.permission.researchRead"),
  perm("m71.research.manage", "m71.permission.researchManage"),
  perm("m71.ethics.decide", "m71.permission.ethicsDecide"),
  perm("m72.accreditation.read", "m72.permission.accreditationRead"),
  perm("m72.accreditation.manage", "m72.permission.accreditationManage"),
  perm("m87.aid.read", "m87.permission.aidRead", true),
  perm("m87.application.submit", "m87.permission.applicationSubmit", true),
  perm("m87.aid.manage", "m87.permission.aidManage", true),
  perm("m88.archive.read", "m88.permission.archiveRead", true),
  perm("m88.archive.manage", "m88.permission.archiveManage", true),
  perm("m88.return.manage", "m88.permission.returnManage"),
  perm("m89.lab.read", "m89.permission.labRead"),
  perm("m89.lab.record", "m89.permission.labRecord"),
  perm("m89.signoff.record", "m89.permission.signoffRecord"),
  perm("m89.lab.manage", "m89.permission.labManage"),
  perm("m90.governance.read", "m90.permission.governanceRead"),
  perm("m90.governance.manage", "m90.permission.governanceManage"),
  perm("m90.policy.read", "m90.permission.policyRead"),
  perm("m90.policy.acknowledge", "m90.permission.policyAcknowledge"),
  perm("m90.policy.manage", "m90.permission.policyManage"),
];

const all = STAGE5_PERMISSIONS.map(({ code }) => code);

/**
 * For non-admins, `m48.payslip.read`, `m50.appraisal.read`, `m49.leave.request` and
 * `m63.ticket.*` cover only their own records. The handlers scope rows (D140 rule 3).
 */
export const STAGE5_ROLE_PERMISSIONS: Readonly<Record<SystemRoleKey, readonly PermissionCode[]>> = {
  owner: all,
  admin: all,
  teacher: [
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
  ],
  guardian: ["m63.ticket.read", "m63.ticket.create", "m87.application.submit", "m90.policy.read"],
  learner: [
    "m59.booking.read",
    "m63.ticket.read",
    "m63.ticket.create",
    "m87.application.submit",
    "m90.policy.read",
    "m90.policy.acknowledge",
  ],
};

// Institution-type availability follows the Stage 5 rows of docs/MODULES.md.
const allTypes: readonly ModuleId[] = [
  "M47",
  "M48",
  "M49",
  "M50",
  "M57",
  "M58",
  "M59",
  "M63",
  "M88",
];

const byType: Readonly<Record<InstitutionType, readonly ModuleId[]>> = {
  ey: [],
  k12: ["M51", "M72", "M87", "M89", "M90"],
  he: ["M51", "M71", "M72", "M87", "M89", "M90"],
  voc: ["M72", "M87", "M89"],
  tp: ["M87"],
  sk: [],
  onl: [],
  grp: ["M87", "M90"],
};

export const STAGE5_ENTITLEMENTS: readonly Entitlement[] = DEMO_TENANTS.flatMap(
  ({ tenantId, type }) =>
    [...allTypes, ...byType[type]].map((moduleId) => ({
      tenantId,
      moduleId,
      enabled: true,
      source: "plan",
      expiresAt: null,
    })),
);

/** Append Stage 5 permissions, system-role grants and entitlements to existing mock access. */
export function withStage5Access<
  A extends {
    permissions: readonly Permission[];
    roles: readonly (typeof ROLES)[number][];
    entitlements: readonly Entitlement[];
  },
>(access: A) {
  const stage5 = stage5AccessFixtures();
  const grants = new Map(stage5.roles.map((role) => [role.id, role.permissions]));
  return {
    permissions: [...access.permissions, ...stage5.permissions],
    roles: access.roles.map((role) => ({
      ...role,
      permissions: [...role.permissions, ...(grants.get(role.id) ?? [])],
    })),
    entitlements: [...access.entitlements, ...stage5.entitlements],
  };
}

/** Stage 5 access additions for the mock database. Roles carry only their Stage 5 grants. */
export function stage5AccessFixtures() {
  return {
    permissions: [...STAGE5_PERMISSIONS],
    roles: ROLES.flatMap((role) => {
      const key = SYSTEM_ROLE_KEYS.find((key) => role.id === roleId(role.tenantId, key));
      return role.system && key
        ? [{ ...role, permissions: [...STAGE5_ROLE_PERMISSIONS[key]] }]
        : [];
    }),
    entitlements: [...STAGE5_ENTITLEMENTS],
  };
}
