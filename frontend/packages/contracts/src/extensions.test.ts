import { describe, expect, it } from "vitest";
import {
  ExtensionInstallSchema,
  ExtensionReviewSchema,
  MarketplaceExtensionSchema,
  ExtensionVersionSchema,
} from "./extensions";

const createdAt = "2026-12-01T09:00:00Z";
const approvedAt = "2026-12-01T10:00:00Z";
const installedAt = "2026-12-01T11:00:00Z";
const removedAt = "2026-12-01T12:00:00Z";
const extension = {
  id: "extension-1",
  slug: "roster-tools",
  kind: "module",
  name: "Roster tools",
  publisher: "Demo publisher",
  summary: "Roster utilities",
  status: "listed",
  createdAt,
};
const permissions = [
  { permission: "m14.learner.read", reason: "Read roster" },
  { permission: "m17.roll.read", reason: "Read attendance" },
];
const version = {
  id: "version-1",
  extensionId: extension.id,
  version: "1.0.0",
  packageFileId: "package-1",
  sha256: "a".repeat(64),
  signature: { algorithm: "ed25519", keyId: "key-1", value: "A".repeat(86) + "==" },
  permissions,
  apiScopes: ["m14.learner.read"],
  locales: [],
  kind: "module",
  minPlatformVersion: "2.0.0",
  publishedAt: createdAt,
};
const review = {
  id: "review-1",
  versionId: version.id,
  status: "approved",
  checks: {
    signatureValid: true,
    malwareScanClean: true,
    permissionsJustified: true,
    accessible: true,
  },
  reviewerId: "reviewer-1",
  notes: null,
  decidedAt: approvedAt,
};
const requested = {
  id: "install-1",
  tenantId: "tenant-1",
  extensionId: extension.id,
  versionId: version.id,
  status: "requested",
  grantedPermissions: ["m14.learner.read"],
  requestedByStaffProfileId: "staff-1",
  approvedByStaffProfileId: null,
  approvedAt: null,
  installedAt: null,
  removedAt: null,
  rejectionReason: null,
  createdAt,
};
const approved = {
  ...requested,
  status: "approved",
  approvedByStaffProfileId: "staff-2",
  approvedAt,
};
const installed = { ...approved, status: "installed", installedAt };
const removed = { ...installed, status: "removed", removedAt };

describe("Marketplace extensions", () => {
  it("accepts a listed module", () => {
    expect(MarketplaceExtensionSchema.parse(extension)).toEqual(extension);
  });
  it.each([{ tenantId: "tenant-1" }, { slug: "Ab" }, { summary: " " }])(
    "rejects invalid listings (%j)",
    (changes) => {
      expect(MarketplaceExtensionSchema.safeParse({ ...extension, ...changes }).success).toBe(
        false,
      );
    },
  );
});

describe("Extension versions", () => {
  it.each([
    version,
    { ...version, kind: "language_pack", locales: ["en-IN", "ta-IN"] },
    { ...version, kind: "theme", permissions: [], apiScopes: [] },
  ])("accepts signed versions", (value) => {
    expect(ExtensionVersionSchema.parse(value)).toEqual(value);
  });

  it.each([
    { extra: true },
    { sha256: "bad" },
    { signature: { ...version.signature, algorithm: "rsa" } },
    { signature: { ...version.signature, value: "!".repeat(88) } },
    { signature: { ...version.signature, extra: true } },
    { permissions: [permissions[0], { ...permissions[0], reason: "Another reason" }] },
    { permissions: [{ ...permissions[0], extra: true }] },
    { permissions: [{ permission: "m61.health.sealed_read", reason: "Health" }] },
    { permissions: [{ permission: "m02.secret.read", reason: "Settings" }] },
    { apiScopes: ["m14.learner.read", "m14.learner.read"] },
    { apiScopes: ["m61.health.sealed_read"] },
    { apiScopes: ["m02.secret.read"] },
    { kind: "theme", apiScopes: [] },
    { kind: "theme", permissions: [] },
    { kind: "language_pack" },
    { kind: "language_pack", locales: ["en-IN", "en-IN"] },
    { locales: ["en-IN"] },
  ])("rejects invalid versions (%j)", (changes) => {
    expect(ExtensionVersionSchema.safeParse({ ...version, ...changes }).success).toBe(false);
  });
});

describe("Extension reviews", () => {
  it.each([
    review,
    { ...review, status: "rejected", notes: "Review failed" },
    { ...review, status: "changes_requested", notes: "Improve accessibility" },
    { ...review, status: "pending", reviewerId: null, decidedAt: null },
  ])("accepts valid review states", (value) => {
    expect(ExtensionReviewSchema.parse(value)).toEqual(value);
  });

  it.each([
    { extra: true },
    { checks: { ...review.checks, extra: true } },
    { checks: { ...review.checks, signatureValid: false } },
    { checks: { ...review.checks, malwareScanClean: false } },
    { checks: { ...review.checks, permissionsJustified: false } },
    { checks: { ...review.checks, accessible: false } },
    { status: "rejected" },
    { status: "changes_requested" },
    { status: "pending", reviewerId: null },
    { status: "pending", decidedAt: null },
    { reviewerId: null },
    { decidedAt: null },
  ])("rejects invalid reviews (%j)", (changes) => {
    expect(ExtensionReviewSchema.safeParse({ ...review, ...changes }).success).toBe(false);
  });
});

describe("Extension installs", () => {
  it.each([
    requested,
    approved,
    installed,
    removed,
    { ...requested, status: "rejected", rejectionReason: "Permission denied" },
  ])("accepts valid install states", (value) => {
    expect(ExtensionInstallSchema.parse(value)).toEqual(value);
  });

  it.each([
    { ...requested, extra: true },
    { ...requested, status: "rejected" },
    { ...requested, approvedAt },
    { ...requested, rejectionReason: "Denied" },
    { ...requested, grantedPermissions: ["m14.learner.read", "m14.learner.read"] },
    { ...requested, grantedPermissions: ["m61.health.sealed_read"] },
    { ...requested, grantedPermissions: ["m02.secret.read"] },
    { ...approved, installedAt },
    { ...installed, approvedAt: null },
    { ...installed, approvedByStaffProfileId: null },
    { ...installed, installedAt: null },
    { ...installed, removedAt },
    { ...removed, removedAt: null },
    { ...removed, removedAt: approvedAt },
  ])("rejects invalid installs (%j)", (value) => {
    expect(ExtensionInstallSchema.safeParse(value).success).toBe(false);
  });
});
