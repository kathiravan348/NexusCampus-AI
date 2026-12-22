import { describe, expect, it } from "vitest";
import {
  MobileAppBuildSchema,
  MobileAppProfileSchema,
  MobileAppReleaseSchema,
  MobileAppSigningKeyRefSchema,
  MobileAppStoreListingSchema,
} from "../../../contracts/src/mobile-apps";
import { INSTITUTION, TENANT, THEME } from "./ids";
import { APP_BUILD, APP_KEY, APP_LISTING, APP_PROFILE, APP_RELEASE } from "./ids-stage7-apps";
import { APP_BUILDS, APP_KEYS, APP_LISTINGS, APP_PROFILES, APP_RELEASES } from "./mobile-apps";
import { GATE_STAFF } from "./visitors-gate";
import { WEB_SITES } from "./website";

const sets = [
  [MobileAppProfileSchema, APP_PROFILES, APP_PROFILE],
  [MobileAppSigningKeyRefSchema, APP_KEYS, APP_KEY],
  [MobileAppBuildSchema, APP_BUILDS, APP_BUILD],
  [MobileAppStoreListingSchema, APP_LISTINGS, APP_LISTING],
  [MobileAppReleaseSchema, APP_RELEASES, APP_RELEASE],
] as const;
const all = sets.map(([, rows]) => rows);
const byId = <T extends { id: string }>(rows: readonly T[], id: string) =>
  rows.find((row) => row.id === id)!;
const staffOf: Record<string, readonly string[]> = {
  [TENANT.littleSteps]: [GATE_STAFF.ls],
  [TENANT.riverside]: [GATE_STAFF.rv, GATE_STAFF.rvLead],
  [TENANT.harmony]: [GATE_STAFF.hm],
};
const at = (value: string) => Date.parse(value);

function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  return value && typeof value === "object" ? Object.values(value).flatMap(strings) : [];
}
function keys(value: unknown): string[] {
  if (!value || typeof value !== "object") return [];
  const own = Array.isArray(value) ? [] : Object.keys(value);
  return [...own, ...Object.values(value).flatMap(keys)];
}

describe("M77 white-label app fixtures", () => {
  it("parses every row and uses unique declared ids", () => {
    const ids: string[] = [];
    for (const [schema, rows, declared] of sets) {
      for (const row of rows) {
        expect(schema.safeParse(row).error, row.id).toBeUndefined();
        ids.push(row.id);
      }
      expect(rows.map((row) => row.id).sort()).toEqual(Object.values(declared).sort());
    }
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("gives each tenant one profile with its own institution, theme and site", () => {
    expect(
      APP_PROFILES.map(({ tenantId, institutionId, themeId }) => [
        tenantId,
        institutionId,
        themeId,
      ]),
    ).toEqual([
      [TENANT.littleSteps, INSTITUTION.littleSteps, THEME.littleSteps],
      [TENANT.riverside, INSTITUTION.riversideSchool, THEME.riversideSchool],
      [TENANT.northbridge, INSTITUTION.northbridge, THEME.northbridge],
      [TENANT.apex, INSTITUTION.apex, THEME.apex],
      [TENANT.harmony, INSTITUTION.harmony, THEME.harmony],
    ]);
    for (const profile of APP_PROFILES) {
      expect(profile.bundleId).toMatch(/^org\.example\.[a-z]+\.app$/);
      expect(profile.iconFileId).toMatch(/^fil-m77-/);
      if (profile.siteId === null) continue;
      const site = byId(WEB_SITES, profile.siteId);
      expect([site.tenantId, site.locales]).toEqual([profile.tenantId, profile.locales]);
    }
  });

  it("keeps listings and builds inside their profile and platform", () => {
    for (const row of APP_LISTINGS) {
      const profile = byId(APP_PROFILES, row.profileId);
      expect(profile.locales, row.id).toContain(row.locale);
      expect(profile.platforms, row.id).toContain(row.platform);
      for (const file of row.screenshotFileIds) expect(file).toMatch(/^fil-m77-shot-/);
    }
    const last = new Map<string, number>();
    for (const build of APP_BUILDS) {
      const profile = byId(APP_PROFILES, build.profileId);
      const key = byId(APP_KEYS, build.signingKeyId);
      expect(build.tenantId, build.id).toBe(profile.tenantId);
      expect(profile.platforms, build.id).toContain(build.platform);
      expect([key.tenantId, key.profileId, key.platform], build.id).toEqual([
        build.tenantId,
        build.profileId,
        build.platform,
      ]);
      expect(at(key.createdAt), build.id).toBeLessThanOrEqual(at(build.requestedAt));
      if (key.rotatedAt !== null) {
        expect(at(build.finishedAt ?? build.requestedAt)).toBeLessThan(at(key.rotatedAt));
      }
      expect(staffOf[build.tenantId], build.id).toContain(build.requestedByStaffProfileId);
      const app = `${build.profileId}:${build.platform}`;
      expect(build.buildNumber, build.id).toBeGreaterThan(last.get(app) ?? 0);
      last.set(app, build.buildNumber);
    }
  });

  it("releases only succeeded builds, once per track, sent by a person", () => {
    for (const release of APP_RELEASES) {
      const build = byId(APP_BUILDS, release.buildId);
      expect(build.status, release.id).toBe("succeeded");
      expect([release.tenantId, release.platform]).toEqual([build.tenantId, build.platform]);
      expect(at(release.createdAt)).toBeGreaterThanOrEqual(at(build.finishedAt!));
      const isReady = release.status === "ready";
      expect(release.externalReleaseId === null, release.id).toBe(isReady);
      if (isReady) continue;
      expect(staffOf[release.tenantId], release.id).toContain(release.submittedByStaffProfileId);
      expect(at(release.submittedAt!)).toBeGreaterThanOrEqual(at(release.createdAt));
    }
    const tracks = APP_RELEASES.map((row) => `${row.buildId}:${row.track}`);
    expect(new Set(tracks).size).toBe(tracks.length);
  });

  it("covers every platform, status and track", () => {
    const covered = (values: readonly string[]) => [...new Set(values)].sort();
    expect(covered(APP_PROFILES.flatMap((row) => row.platforms))).toEqual(["android", "ios"]);
    expect(covered(APP_PROFILES.map((row) => row.status))).toEqual(["active", "draft", "retired"]);
    expect(covered(APP_KEYS.map((row) => row.status))).toEqual(["active", "revoked", "rotated"]);
    expect(covered(APP_BUILDS.map((row) => row.status))).toEqual([
      "building",
      "cancelled",
      "failed",
      "queued",
      "succeeded",
    ]);
    expect(covered(APP_RELEASES.map((row) => row.status))).toEqual([
      "in_review",
      "ready",
      "rejected",
      "released",
      "submitted",
      "withdrawn",
    ]);
    expect(covered(APP_RELEASES.map((row) => row.track))).toEqual([
      "beta",
      "internal",
      "production",
    ]);
  });

  it("holds references and public content only", () => {
    for (const key of ["secret", "password", "token", "privateKey", "path"]) {
      expect(keys(all)).not.toContain(key);
    }
    for (const row of APP_KEYS) expect(row.fingerprintSha256).toMatch(/^(\d)\1{63}$/);
    for (const text of strings(all)) {
      expect(text).not.toMatch(/openbao|vault|@|http:\/\/|<[a-z]/i);
      if (!/^(\d)\1{63}$/.test(text)) {
        expect(text).not.toMatch(/\+?\d[\d ()-]{8,}\d(?![\d:T])/);
      }
      if (text.startsWith("https:")) expect(text).toMatch(/^https:\/\/www\.example\.org\//);
    }
  });
});
