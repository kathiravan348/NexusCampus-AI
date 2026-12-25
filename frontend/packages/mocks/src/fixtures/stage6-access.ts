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

export const STAGE6_PERMISSIONS: readonly Permission[] = [
  perm("m52.transport.read", "m52.permission.transportRead"),
  perm("m52.transport.manage", "m52.permission.transportManage"),
  perm("m52.boarding.record", "m52.permission.boardingRecord", true),
  perm("m52.attendance.take", "m52.permission.attendanceTake", true),
  perm("m52.leader.mark", "m52.permission.leaderMark", true),
  perm("m53.hostel.read", "m53.permission.hostelRead"),
  perm("m53.hostel.manage", "m53.permission.hostelManage"),
  perm("m53.rollcall.record", "m53.permission.rollcallRecord"),
  perm("m53.outpass.request", "m53.permission.outpassRequest"),
  perm("m53.outpass.approve", "m53.permission.outpassApprove"),
  perm("m54.menu.read", "m54.permission.menuRead"),
  perm("m54.menu.manage", "m54.permission.menuManage"),
  perm("m54.preorder.create", "m54.permission.preorderCreate"),
  perm("m54.pos.sell", "m54.permission.posSell"),
  perm("m55.store.read", "m55.permission.storeRead"),
  perm("m55.store.manage", "m55.permission.storeManage"),
  perm("m55.order.create", "m55.permission.orderCreate"),
  perm("m55.pos.sell", "m55.permission.posSell"),
  perm("m56.wallet.read", "m56.permission.walletRead", true),
  perm("m56.wallet.topup", "m56.permission.walletTopup", true),
  perm("m56.wallet.manage", "m56.permission.walletManage", true),
  perm("m56.limit.set", "m56.permission.limitSet", true),
  perm("m60.visitor.read", "m60.permission.visitorRead"),
  perm("m60.visitor.manage", "m60.permission.visitorManage"),
  perm("m60.gate.record", "m60.permission.gateRecord", true),
  perm("m60.pickup.verify", "m60.permission.pickupVerify", true),
  perm("m61.health.read", "m61.permission.healthRead", true),
  perm("m61.health.record", "m61.permission.healthRecord", true),
  perm("m61.medication.administer", "m61.permission.medicationAdminister", true),
  perm("m62.behaviour.read", "m62.permission.behaviourRead", true),
  perm("m62.behaviour.record", "m62.permission.behaviourRecord", true),
  perm("m62.counselling.manage", "m62.permission.counsellingManage", true),
  perm("m62.safeguarding.manage", "m62.permission.safeguardingManage", true),
  perm("m64.events.read", "m64.permission.eventsRead"),
  perm("m64.events.manage", "m64.permission.eventsManage"),
  perm("m64.registration.create", "m64.permission.registrationCreate"),
  perm("m64.housepoints.award", "m64.permission.housepointsAward"),
  perm("m65.sports.read", "m65.permission.sportsRead"),
  perm("m65.sports.manage", "m65.permission.sportsManage"),
  perm("m65.fitness.record", "m65.permission.fitnessRecord", true),
  perm("m66.trips.read", "m66.permission.tripsRead"),
  perm("m66.trips.manage", "m66.permission.tripsManage"),
  perm("m66.consent.give", "m66.permission.consentGive", true),
  perm("m66.rollcall.record", "m66.permission.rollcallRecord", true),
  perm("m67.placement.read", "m67.permission.placementRead"),
  perm("m67.placement.manage", "m67.permission.placementManage"),
  perm("m67.application.submit", "m67.permission.applicationSubmit"),
  perm("m67.match.decide", "m67.permission.matchDecide"),
  perm("m68.internship.read", "m68.permission.internshipRead"),
  perm("m68.internship.manage", "m68.permission.internshipManage"),
  perm("m68.logbook.write", "m68.permission.logbookWrite"),
  perm("m68.logbook.approve", "m68.permission.logbookApprove"),
  perm("m69.international.read", "m69.permission.internationalRead", true),
  perm("m69.international.manage", "m69.permission.internationalManage", true),
  perm("m69.transfer.decide", "m69.permission.transferDecide"),
  perm("m70.alumni.read", "m70.permission.alumniRead", true),
  perm("m70.alumni.manage", "m70.permission.alumniManage", true),
  perm("m70.donation.manage", "m70.permission.donationManage", true),
  perm("m85.emergency.read", "m85.permission.emergencyRead"),
  perm("m85.emergency.manage", "m85.permission.emergencyManage"),
  perm("m85.muster.record", "m85.permission.musterRecord", true),
  perm("m85.broadcast.send", "m85.permission.broadcastSend"),
];

const all = STAGE6_PERMISSIONS.map(({ code }) => code);

/**
 * No system role but owner and admin reads M61 health, M62 counselling or safeguarding, M65 fitness, M69 documents
 * or M70 donors (D192 rule 2): named restricted roles (nurse, counsellor, coach…) are custom roles. Guardian and
 * learner grants cover only their own child or their own records; the handlers scope rows (D140 rule 3).
 */
export const STAGE6_ROLE_PERMISSIONS: Readonly<Record<SystemRoleKey, readonly PermissionCode[]>> = {
  owner: all,
  admin: all,
  teacher: [
    "m52.transport.read",
    "m53.hostel.read",
    "m53.rollcall.record",
    "m54.menu.read",
    "m55.store.read",
    "m60.visitor.read",
    "m60.pickup.verify",
    "m62.behaviour.record",
    "m64.events.read",
    "m64.registration.create",
    "m64.housepoints.award",
    "m65.sports.read",
    "m66.trips.read",
    "m66.rollcall.record",
    "m67.placement.read",
    "m68.internship.read",
    "m85.emergency.read",
    "m85.muster.record",
  ],
  guardian: [
    "m52.transport.read",
    "m53.outpass.request",
    "m54.menu.read",
    "m54.preorder.create",
    "m55.store.read",
    "m55.order.create",
    "m56.wallet.read",
    "m56.wallet.topup",
    "m56.limit.set",
    "m64.events.read",
    "m64.registration.create",
    "m65.sports.read",
    "m66.trips.read",
    "m66.consent.give",
    "m85.emergency.read",
  ],
  learner: [
    "m53.hostel.read",
    "m53.outpass.request",
    "m54.menu.read",
    "m54.preorder.create",
    "m55.store.read",
    "m55.order.create",
    "m56.wallet.read",
    "m64.events.read",
    "m64.registration.create",
    "m65.sports.read",
    "m66.trips.read",
    "m66.consent.give",
    "m67.placement.read",
    "m67.application.submit",
    "m68.internship.read",
    "m68.logbook.write",
    "m85.emergency.read",
  ],
};

// Institution-type availability follows the Types column of the Stage 6 rows in docs/MODULES.md. A group tenant
// (`grp`, Riverside) runs a K12 school, so it gets the K12 set.
const allTypes: readonly ModuleId[] = ["M54", "M55", "M60", "M61", "M62", "M64", "M66", "M85"];

const byType: Readonly<Record<InstitutionType, readonly ModuleId[]>> = {
  ey: ["M52"],
  k12: ["M52", "M53", "M56", "M65", "M67", "M69", "M70"],
  he: ["M52", "M53", "M56", "M65", "M67", "M68", "M69", "M70"],
  voc: ["M53", "M67", "M68"],
  tp: [],
  sk: ["M65"],
  onl: [],
  grp: ["M52", "M53", "M56", "M65", "M67", "M69", "M70"],
};

export const STAGE6_ENTITLEMENTS: readonly Entitlement[] = DEMO_TENANTS.flatMap(
  ({ tenantId, type }) =>
    [...allTypes, ...byType[type]].map((moduleId) => ({
      tenantId,
      moduleId,
      enabled: true,
      source: "plan",
      expiresAt: null,
    })),
);

/** Append Stage 6 permissions, system-role grants and entitlements to existing mock access. */
export function withStage6Access<
  A extends {
    permissions: readonly Permission[];
    roles: readonly (typeof ROLES)[number][];
    entitlements: readonly Entitlement[];
  },
>(access: A) {
  const stage6 = stage6AccessFixtures();
  const grants = new Map(stage6.roles.map((role) => [role.id, role.permissions]));
  return {
    permissions: [...access.permissions, ...stage6.permissions],
    roles: access.roles.map((role) => ({
      ...role,
      permissions: [...role.permissions, ...(grants.get(role.id) ?? [])],
    })),
    entitlements: [...access.entitlements, ...stage6.entitlements],
  };
}

/** Stage 6 access additions for the mock database. Roles carry only their Stage 6 grants. */
export function stage6AccessFixtures() {
  return {
    permissions: [...STAGE6_PERMISSIONS],
    roles: ROLES.flatMap((role) => {
      const key = SYSTEM_ROLE_KEYS.find((key) => role.id === roleId(role.tenantId, key));
      return role.system && key
        ? [{ ...role, permissions: [...STAGE6_ROLE_PERMISSIONS[key]] }]
        : [];
    }),
    entitlements: [...STAGE6_ENTITLEMENTS],
  };
}
