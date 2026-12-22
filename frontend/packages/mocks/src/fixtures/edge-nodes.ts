import type {
  EdgeEnrolment,
  EdgeHealth,
  EdgeNode,
  EdgeServedModule,
  EdgeSyncConflict,
} from "../../../contracts/src/edge";
import { STAFF_EMPLOYMENTS } from "./hr";
import { TENANT } from "./ids";
import { STAFF_EMPLOYMENT } from "./ids-stage5-people";
import { EDGE_CONFLICT, EDGE_ENROLMENT, EDGE_NODE } from "./ids-stage7-edge";
import { DEVICE } from "./sync";
import { GATE_STAFF } from "./visitors-gate";

const createdAt = "2026-12-14T09:00:00Z";
const expiresAt = "2026-12-15T09:00:00Z";
const enrolledAt = "2026-12-14T11:00:00Z";
const retiredAt = "2026-12-19T09:00:00Z";
const syncedAt = "2026-12-22T05:30:00Z";
const reportedAt = "2026-12-22T06:00:00Z";
const offlineSince = "2026-12-21T14:00:00Z";

const staffProfileOf = (employmentId: string): string => {
  const row = STAFF_EMPLOYMENTS.find((employment) => employment.id === employmentId);
  if (!row) throw new Error(`Missing staff employment ${employmentId}`);
  return row.staffProfileId;
};

/** Two different people per tenant: one asks for an enrolment, the other decides it. */
export const EDGE_STAFF = {
  rv: { tenantId: TENANT.riverside, requester: GATE_STAFF.rv, approver: GATE_STAFF.rvLead },
  nb: {
    tenantId: TENANT.northbridge,
    requester: staffProfileOf(STAFF_EMPLOYMENT.nbElena),
    approver: GATE_STAFF.nb,
  },
  ls: {
    tenantId: TENANT.littleSteps,
    requester: GATE_STAFF.ls,
    approver: staffProfileOf(STAFF_EMPLOYMENT.lsPriya),
  },
  hm: {
    tenantId: TENANT.harmony,
    requester: staffProfileOf(STAFF_EMPLOYMENT.hmDaniel),
    approver: GATE_STAFF.hm,
  },
} as const;

const served = (moduleId: string, items: number, at = syncedAt): EdgeServedModule => ({
  moduleId,
  offlineLevel: "L3",
  referenceDataSyncedAt: items === 0 ? null : at,
  referenceDataItems: items,
});

const enrolledNode = {
  softwareVersion: "7.0.0",
  encryptionAtRest: true,
  lastSeenAt: reportedAt,
  enrolledAt,
  retiredAt: null,
  createdAt,
} as const;

export const EDGE_NODES: readonly EdgeNode[] = [
  {
    ...enrolledNode,
    id: EDGE_NODE.rvNorth,
    tenantId: TENANT.riverside,
    name: "North campus node",
    siteLabel: "North campus, server room",
    status: "active",
    servedModules: [served("M60", 340), served("M56", 512), served("M85", 0)],
  },
  {
    ...enrolledNode,
    id: EDGE_NODE.rvSouth,
    tenantId: TENANT.riverside,
    name: "South campus node",
    siteLabel: "South campus, main gate",
    status: "offline",
    servedModules: [served("M60", 280, offlineSince)],
    lastSeenAt: offlineSince,
  },
  {
    ...enrolledNode,
    id: EDGE_NODE.northbridge,
    tenantId: TENANT.northbridge,
    name: "Main campus node",
    siteLabel: "Library, ground floor",
    status: "degraded",
    servedModules: [served("M60", 910), served("M56", 1460)],
  },
  {
    ...enrolledNode,
    id: EDGE_NODE.littleSteps,
    tenantId: TENANT.littleSteps,
    name: "Centre node",
    siteLabel: "Reception",
    status: "enrolling",
    servedModules: [],
    lastSeenAt: null,
    enrolledAt: null,
  },
  {
    ...enrolledNode,
    id: EDGE_NODE.harmony,
    tenantId: TENANT.harmony,
    name: "Studio node",
    siteLabel: "Front desk",
    status: "retired",
    softwareVersion: "6.4.2",
    servedModules: [served("M60", 60, retiredAt)],
    lastSeenAt: retiredAt,
    retiredAt,
  },
];

/** Only the four-character hint is shown; the full code never appears in any row. */
const approved = (
  id: string,
  nodeId: string,
  staff: (typeof EDGE_STAFF)[keyof typeof EDGE_STAFF],
  codeHint: string,
): EdgeEnrolment => ({
  id,
  tenantId: staff.tenantId,
  nodeId,
  requestedByStaffProfileId: staff.requester,
  status: "approved",
  codeHint,
  expiresAt,
  approvedByStaffProfileId: staff.approver,
  decidedAt: enrolledAt,
  rejectionReason: null,
  createdAt,
});
const lsApproved = approved(
  EDGE_ENROLMENT.lsRejected,
  EDGE_NODE.littleSteps,
  EDGE_STAFF.ls,
  "L2RJ",
);
const undecided = { approvedByStaffProfileId: null, decidedAt: null } as const;

export const EDGE_ENROLMENTS: readonly EdgeEnrolment[] = [
  approved(EDGE_ENROLMENT.rvNorth, EDGE_NODE.rvNorth, EDGE_STAFF.rv, "N7QK"),
  approved(EDGE_ENROLMENT.rvSouth, EDGE_NODE.rvSouth, EDGE_STAFF.rv, "S4TW"),
  approved(EDGE_ENROLMENT.northbridge, EDGE_NODE.northbridge, EDGE_STAFF.nb, "B9MX"),
  approved(EDGE_ENROLMENT.harmony, EDGE_NODE.harmony, EDGE_STAFF.hm, "H3VC"),
  { ...lsApproved, status: "rejected", rejectionReason: "The node was not in its agreed place." },
  {
    ...lsApproved,
    ...undecided,
    id: EDGE_ENROLMENT.lsExpired,
    status: "expired",
    codeHint: "L5EX",
    createdAt: "2026-12-16T09:00:00Z",
    expiresAt: "2026-12-17T09:00:00Z",
  },
  {
    ...lsApproved,
    ...undecided,
    id: EDGE_ENROLMENT.lsPending,
    status: "pending",
    codeHint: "L8PD",
    createdAt: "2026-12-22T05:00:00Z",
    expiresAt: "2026-12-23T05:00:00Z",
  },
];

const healthy = {
  reportedAt,
  cpuPercent: 18.5,
  diskFreePercent: 64,
  outboxPending: 0,
  oldestPendingAt: null,
  lastSyncAt: syncedAt,
  issueKeys: [],
};

export const EDGE_HEALTH: readonly EdgeHealth[] = [
  { ...healthy, nodeId: EDGE_NODE.rvNorth, syncState: "in_sync" },
  {
    ...healthy,
    nodeId: EDGE_NODE.northbridge,
    cpuPercent: 82,
    diskFreePercent: 6.5,
    outboxPending: 14,
    oldestPendingAt: "2026-12-22T02:15:00Z",
    lastSyncAt: "2026-12-22T02:10:00Z",
    syncState: "failing",
    issueKeys: ["m79.health.issue.diskLow", "m79.health.issue.syncFailing"],
  },
  {
    ...healthy,
    nodeId: EDGE_NODE.rvSouth,
    reportedAt: offlineSince,
    outboxPending: 5,
    oldestPendingAt: "2026-12-21T13:20:00Z",
    lastSyncAt: "2026-12-21T13:15:00Z",
    syncState: "behind",
  },
  {
    ...healthy,
    nodeId: EDGE_NODE.harmony,
    reportedAt: retiredAt,
    lastSyncAt: retiredAt,
    syncState: "paused",
  },
];

const rvConflict = {
  tenantId: TENANT.riverside,
  nodeId: EDGE_NODE.rvNorth,
  deviceId: DEVICE.rvNorthTablet,
  clientVersion: 2,
  serverVersion: 3,
  createdAt: "2026-12-21T08:00:00Z",
} as const;
const nbConflict = {
  ...rvConflict,
  tenantId: TENANT.northbridge,
  nodeId: EDGE_NODE.northbridge,
  deviceId: DEVICE.nbRobertMac,
} as const;
const open = { status: "open", resolution: null, resolvedAt: null } as const;
const resolved = (resolution: "keep_server" | "keep_client" | "merged") =>
  ({ status: "resolved", resolution, resolvedAt: "2026-12-21T10:00:00Z" }) as const;
const gate = {
  moduleId: "M60",
  operation: "gate.record",
  mergeRule: "append-only",
  summaryKey: "m79.conflict.gateRecorded",
  safetyRecord: true,
} as const;
const pass = {
  moduleId: "M60",
  operation: "pass.update",
  mergeRule: "lww-audited",
  summaryKey: "m79.conflict.passChanged",
  safetyRecord: false,
} as const;
const debit = {
  ...pass,
  moduleId: "M56",
  operation: "wallet.debit",
  mergeRule: "manual-review-only",
  summaryKey: "m79.conflict.walletDebited",
} as const;
const card = {
  ...pass,
  moduleId: "M56",
  operation: "card.update",
  summaryKey: "m79.conflict.cardChanged",
} as const;
const muster = {
  ...gate,
  moduleId: "M85",
  operation: "muster.mark",
  summaryKey: "m79.conflict.musterMarked",
} as const;

/** Safety and append-only records are never overwritten by the edge write. */
export const EDGE_CONFLICTS: readonly EdgeSyncConflict[] = [
  { id: EDGE_CONFLICT.rvGate, ...rvConflict, ...gate, ...open },
  { id: EDGE_CONFLICT.rvWallet, ...rvConflict, ...debit, ...open },
  { id: EDGE_CONFLICT.rvMuster, ...rvConflict, ...muster, ...resolved("keep_server") },
  { id: EDGE_CONFLICT.nbPass, ...nbConflict, ...pass, ...resolved("merged") },
  { id: EDGE_CONFLICT.nbCard, ...nbConflict, ...card, ...resolved("keep_client") },
];
