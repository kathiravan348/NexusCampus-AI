import { describe, expect, it } from "vitest";
import {
  EdgeEnrolmentSchema,
  EdgeHealthSchema,
  EdgeNodeSchema,
  EdgeServedModuleSchema,
  EdgeSyncConflictSchema,
} from "./edge";

const createdAt = "2026-12-01T09:00:00Z";
const enrolledAt = "2026-12-01T10:00:00Z";
const retiredAt = "2026-12-01T11:00:00Z";
const module = {
  moduleId: "M17",
  offlineLevel: "L3",
  referenceDataSyncedAt: enrolledAt,
  referenceDataItems: 100,
};
const node = {
  id: "edge-1",
  tenantId: "tenant-1",
  name: "Campus hub",
  siteLabel: "Main campus",
  status: "active",
  softwareVersion: "1.0.0",
  servedModules: [module, { ...module, moduleId: "M60" }],
  encryptionAtRest: true,
  lastSeenAt: enrolledAt,
  enrolledAt,
  retiredAt: null,
  createdAt,
};
const pending = {
  id: "enrolment-1",
  tenantId: node.tenantId,
  nodeId: node.id,
  requestedByStaffProfileId: "staff-1",
  status: "pending",
  codeHint: "AB12",
  expiresAt: "2026-12-02T09:00:00Z",
  approvedByStaffProfileId: null,
  decidedAt: null,
  rejectionReason: null,
  createdAt,
};
const approved = {
  ...pending,
  status: "approved",
  approvedByStaffProfileId: "staff-2",
  decidedAt: enrolledAt,
};
const rejected = { ...approved, status: "rejected", rejectionReason: "Request denied" };
const health = {
  nodeId: node.id,
  reportedAt: retiredAt,
  cpuPercent: 12.5,
  diskFreePercent: 80,
  outboxPending: 0,
  oldestPendingAt: null,
  lastSyncAt: enrolledAt,
  syncState: "in_sync",
  issueKeys: [],
};
const behind = {
  ...health,
  syncState: "behind",
  outboxPending: 2,
  oldestPendingAt: enrolledAt,
  issueKeys: ["m79.health.behind"],
};
const conflict = {
  id: "conflict-1",
  tenantId: node.tenantId,
  deviceId: "device-1",
  nodeId: node.id,
  moduleId: "M60",
  operation: "gate.record",
  mergeRule: "manual-review-only",
  summaryKey: "m60.gate.conflict",
  clientVersion: 1,
  serverVersion: 2,
  status: "resolved",
  resolution: "keep_server",
  safetyRecord: true,
  createdAt,
  resolvedAt: enrolledAt,
};

describe("Edge served modules", () => {
  it.each([module, { ...module, referenceDataSyncedAt: null, referenceDataItems: 0 }])(
    "accepts L3 reference data metadata",
    (value) => {
      expect(EdgeServedModuleSchema.parse(value)).toEqual(value);
    },
  );
  it.each([
    { offlineLevel: "L2" },
    { referenceDataItems: -1 },
    { referenceDataItems: 1.5 },
    { extra: true },
  ])("rejects invalid served module (%j)", (changes) => {
    expect(EdgeServedModuleSchema.safeParse({ ...module, ...changes }).success).toBe(false);
  });
});

describe("Edge nodes", () => {
  it.each([
    node,
    { ...node, status: "enrolling", enrolledAt: null, servedModules: [], lastSeenAt: null },
    { ...node, status: "retired", retiredAt },
    { ...node, status: "degraded" },
    { ...node, status: "offline" },
  ])("accepts valid node states", (value) => {
    expect(EdgeNodeSchema.parse(value)).toEqual(value);
  });

  it.each([
    { extra: true },
    { encryptionAtRest: false },
    { servedModules: [{ ...module, offlineLevel: "L2" }] },
    { servedModules: [module, { ...module, referenceDataItems: 1 }] },
    {
      servedModules: Array.from({ length: 41 }, (_, i) => ({
        ...module,
        moduleId: "M" + String(i + 1).padStart(2, "0"),
      })),
    },
    { enrolledAt: null },
    { status: "enrolling" },
    { status: "retired" },
    { status: "retired", retiredAt: createdAt },
    { retiredAt },
  ])("rejects invalid node (%j)", (changes) => {
    expect(EdgeNodeSchema.safeParse({ ...node, ...changes }).success).toBe(false);
  });
});

describe("Edge enrolment", () => {
  it.each([pending, approved, rejected, { ...pending, status: "expired" }])(
    "accepts valid enrolment states",
    (value) => {
      expect(EdgeEnrolmentSchema.parse(value)).toEqual(value);
    },
  );

  it.each([
    { ...pending, code: "ABCDAB12" },
    { ...pending, codeHint: "ABC123" },
    { ...pending, codeHint: "ab12" },
    { ...pending, expiresAt: "2026-12-02T10:00:00Z" },
    { ...pending, expiresAt: createdAt },
    { ...pending, approvedByStaffProfileId: "staff-2" },
    { ...pending, decidedAt: enrolledAt },
    { ...pending, rejectionReason: "Denied" },
    { ...approved, approvedByStaffProfileId: null },
    { ...approved, decidedAt: null },
    { ...rejected, rejectionReason: null },
    { ...rejected, rejectionReason: " " },
    { ...rejected, rejectionReason: "x".repeat(301) },
  ])("rejects invalid enrolment (%j)", (value) => {
    expect(EdgeEnrolmentSchema.safeParse(value).success).toBe(false);
  });
});

describe("Edge health", () => {
  it.each([health, behind])("accepts health reports", (value) => {
    expect(EdgeHealthSchema.parse(value)).toEqual(value);
  });

  it.each([
    { extra: true },
    { cpuPercent: 101 },
    { diskFreePercent: -1 },
    { outboxPending: 1 },
    { oldestPendingAt: enrolledAt },
    { outboxPending: -1 },
    { issueKeys: ["m79.health.behind", "m79.health.behind"] },
    { issueKeys: Array.from({ length: 11 }, (_, i) => "m79.health.issue" + i) },
    { issueKeys: ["free text"] },
  ])("rejects invalid report (%j)", (changes) => {
    expect(EdgeHealthSchema.safeParse({ ...health, ...changes }).success).toBe(false);
  });
});

describe("Edge sync conflicts", () => {
  it.each([
    conflict,
    { ...conflict, safetyRecord: false, resolution: "keep_client" },
    { ...conflict, mergeRule: "append-only" },
    { ...conflict, status: "open", resolution: null, resolvedAt: null },
  ])("accepts valid conflicts", (value) => {
    expect(EdgeSyncConflictSchema.parse(value)).toEqual(value);
  });

  it.each([
    { extra: true },
    { resolution: "keep_client" },
    { safetyRecord: false, mergeRule: "append-only", resolution: "keep_client" },
    { resolvedAt: null },
    { resolvedAt: "2026-12-01T08:00:00Z" },
    { resolution: null },
    { status: "open", resolvedAt: null },
    { status: "open", resolution: null },
  ])("rejects invalid conflict (%j)", (changes) => {
    expect(EdgeSyncConflictSchema.safeParse({ ...conflict, ...changes }).success).toBe(false);
  });
});
