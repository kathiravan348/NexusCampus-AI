import {
  ExtensionInstallSchema,
  ExtensionReviewSchema,
  ExtensionVersionSchema,
  MarketplaceExtensionSchema,
} from "../../../contracts/src/extensions";
import { describe, expect, it } from "vitest";
import { TENANT } from "./ids";
import { MKT_EXTENSION, MKT_INSTALL, MKT_REVIEW, MKT_VERSION } from "./ids-stage7-marketplace";
import { MKT_EXTENSIONS, MKT_INSTALLS, MKT_REVIEWS, MKT_VERSIONS } from "./marketplace";
import { PERMISSIONS } from "./rbac";
import { GATE_STAFF } from "./visitors-gate";

const sets = [
  [MarketplaceExtensionSchema, MKT_EXTENSIONS, MKT_EXTENSION],
  [ExtensionVersionSchema, MKT_VERSIONS, MKT_VERSION],
  [ExtensionReviewSchema, MKT_REVIEWS, MKT_REVIEW],
  [ExtensionInstallSchema, MKT_INSTALLS, MKT_INSTALL],
] as const;

describe("M76 marketplace fixtures", () => {
  it("parses every row and uses unique declared ids and slugs", () => {
    const ids: string[] = [];
    for (const [schema, rows, declared] of sets) {
      for (const row of rows) {
        expect(schema.safeParse(row).error, row.id).toBeUndefined();
        ids.push(row.id);
      }
      expect(rows.map((row) => row.id).sort()).toEqual(Object.values(declared).sort());
    }
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(MKT_EXTENSIONS.map((row) => row.slug)).size).toBe(5);
    expect(MKT_EXTENSIONS.map(({ kind, status }) => [kind, status])).toEqual([
      ["module", "listed"],
      ["module", "listed"],
      ["module", "withdrawn"],
      ["theme", "listed"],
      ["language_pack", "listed"],
    ]);
  });

  it("links each version to its extension and exactly one review", () => {
    for (const version of MKT_VERSIONS) {
      const extension = MKT_EXTENSIONS.find((row) => row.id === version.extensionId);
      expect(extension?.kind).toBe(version.kind);
      expect(MKT_REVIEWS.filter((row) => row.versionId === version.id)).toHaveLength(1);
      expect(version.packageFileId).toMatch(/^fil-m76-/);
      expect(version.minPlatformVersion).toBe("7.0.0");
    }
    expect(MKT_REVIEWS.map((row) => row.status)).toEqual([
      "approved",
      "pending",
      "approved",
      "changes_requested",
      "approved",
      "approved",
    ]);
    const timetable = MKT_VERSIONS.filter((row) => row.extensionId === MKT_EXTENSION.timetable);
    expect(timetable.map((row) => row.version)).toEqual(["1.0.0", "1.1.0"]);
    expect(timetable[1]?.permissions).toEqual([
      ...(timetable[0]?.permissions ?? []),
      expect.objectContaining({ permission: "m05.plan.read" }),
    ]);
    expect(MKT_VERSIONS.find((row) => row.kind === "language_pack")?.locales).toEqual(["mr-IN"]);
  });

  it("uses explicit non-sensitive read permissions and scopes", () => {
    for (const version of MKT_VERSIONS) {
      if (version.kind === "module") {
        expect(version.permissions.length).toBeGreaterThanOrEqual(1);
        expect(version.permissions.length).toBeLessThanOrEqual(3);
        expect(version.apiScopes.length).toBeLessThanOrEqual(2);
      } else {
        expect(version.permissions).toEqual([]);
        expect(version.apiScopes).toEqual([]);
      }
      for (const code of [
        ...version.permissions.map((row) => row.permission),
        ...version.apiScopes,
      ]) {
        expect(PERMISSIONS.find((row) => row.code === code)?.sensitive).toBe(false);
        expect(code).toMatch(/\.read$/);
        expect(code).not.toMatch(/^m6[12]\.|sealed|secret/i);
      }
    }
  });

  it("covers all install statuses with tenant staff, approved versions and declared grants", () => {
    expect(
      MKT_INSTALLS.map(({ tenantId, status, versionId }) => [tenantId, status, versionId]),
    ).toEqual([
      [TENANT.riverside, "installed", MKT_VERSION.timetable],
      [TENANT.riverside, "requested", MKT_VERSION.library],
      [TENANT.littleSteps, "installed", MKT_VERSION.language],
      [TENANT.northbridge, "approved", MKT_VERSION.theme],
      [TENANT.apex, "rejected", MKT_VERSION.withdrawn],
      [TENANT.harmony, "removed", MKT_VERSION.library],
    ]);
    const staff = new Map<string, string>([
      [TENANT.riverside, GATE_STAFF.rv],
      [TENANT.littleSteps, GATE_STAFF.ls],
      [TENANT.northbridge, GATE_STAFF.nb],
      [TENANT.apex, GATE_STAFF.ax],
      [TENANT.harmony, GATE_STAFF.hm],
    ]);
    for (const install of MKT_INSTALLS) {
      const version = MKT_VERSIONS.find((row) => row.id === install.versionId);
      expect(version?.extensionId).toBe(install.extensionId);
      expect(install.requestedByStaffProfileId).toBe(staff.get(install.tenantId));
      if (["approved", "installed", "removed"].includes(install.status)) {
        expect(MKT_REVIEWS.find((row) => row.versionId === install.versionId)?.status).toBe(
          "approved",
        );
        expect(install.approvedByStaffProfileId).toBe(
          install.tenantId === TENANT.riverside ? GATE_STAFF.rvLead : staff.get(install.tenantId),
        );
      }
      if (["requested", "rejected"].includes(install.status)) {
        expect(install.grantedPermissions).toEqual([]);
      }
      for (const grant of install.grantedPermissions) {
        expect(version?.permissions.map((row) => row.permission)).toContain(grant);
      }
      const dates = [
        install.createdAt,
        install.approvedAt,
        install.installedAt,
        install.removedAt,
      ].filter(Boolean);
      expect(dates).toEqual([...dates].sort());
    }
  });

  it("contains demo signatures and no sensitive content or key material", () => {
    for (const version of MKT_VERSIONS) {
      expect(version.sha256).toBe("a".repeat(64));
      expect(version.signature.value).toBe("A".repeat(86) + "==");
      expect(version.signature.keyId).toBe("demo-signing-key-1");
    }
    const rows = [...MKT_EXTENSIONS, ...MKT_VERSIONS, ...MKT_REVIEWS, ...MKT_INSTALLS];
    const serialized = JSON.stringify(rows);
    expect(serialized).not.toMatch(/"(?:secret|token|password|privateKey)"\s*:/i);
    expect(serialized).not.toMatch(/(?:openbao|vault)[:/]/i);
    expect(serialized).not.toMatch(/health|medical|safeguard|allerg/i);
    expect(serialized).not.toMatch(/\+\d[\d ()-]{5,}\d/);
    expect(serialized).not.toMatch(/"(?:\(\d{2,4}\)|\d{2,4})[ -]\d{3}[ -]\d{4}"/);
    expect(serialized).not.toMatch(/[^\s@"]+@[^\s@"]+\.[a-z]+/i);
    expect(serialized).not.toMatch(/http:\/\//i);
    const withoutFiller = serialized
      .replaceAll("a".repeat(64), "")
      .replaceAll("A".repeat(86) + "==", "");
    expect(withoutFiller).not.toMatch(/\d{8,}/);
    for (const extension of MKT_EXTENSIONS) {
      expect(["Demo Studio", "Demo Language Works"]).toContain(extension.publisher);
    }
  });
});
