import { describe, expect, it } from "vitest";
import {
  MobileAppBuildSchema,
  MobileAppProfileSchema,
  MobileAppReleaseSchema,
  MobileAppSigningKeyRefSchema,
  MobileAppStoreListingSchema,
} from "./mobile-apps";

const createdAt = "2026-12-21T09:00:00Z";
const later = "2026-12-21T10:00:00Z";
const earlier = "2026-12-21T08:00:00Z";
const profile = {
  id: "profile-1",
  tenantId: "tenant-1",
  institutionId: "institution-1",
  appName: "Example Academy",
  shortName: "Academy",
  bundleId: "org.example.academy",
  themeId: "theme-1",
  iconFileId: "icon-1",
  siteId: null,
  defaultLocale: "en-IN",
  locales: ["en-IN", "ta-IN"],
  platforms: ["ios", "android"],
  status: "active",
  createdAt,
  updatedAt: later,
};
const key = {
  id: "signing-ref-1",
  tenantId: profile.tenantId,
  profileId: profile.id,
  platform: "ios",
  keyId: "key-1",
  fingerprintSha256: "a".repeat(64),
  status: "active",
  createdAt,
  rotatedAt: null,
};
const queued = {
  id: "build-1",
  tenantId: profile.tenantId,
  profileId: profile.id,
  platform: "ios",
  version: "1.0.0",
  buildNumber: 1,
  pwaVersion: "2.1.0",
  signingKeyId: key.id,
  requestedByStaffProfileId: "staff-1",
  status: "queued",
  artifactFileId: null,
  failureKey: null,
  requestedAt: createdAt,
  finishedAt: null,
};
const succeeded = {
  ...queued,
  status: "succeeded",
  artifactFileId: "artifact-1",
  finishedAt: later,
};
const failed = {
  ...queued,
  status: "failed",
  failureKey: "m77.build.failed",
  finishedAt: later,
};
const listing = {
  id: "listing-1",
  profileId: profile.id,
  platform: "ios",
  locale: "en-IN",
  title: "Example Academy",
  shortDescription: "Your institution on mobile",
  description: "Access the institution's learning platform.",
  privacyPolicyUrl: "https://example.org/privacy",
  supportUrl: "https://example.org/support",
  screenshotFileIds: ["screen-1", "screen-2", "screen-3"],
  updatedAt: later,
};
const ready = {
  id: "release-1",
  tenantId: profile.tenantId,
  buildId: succeeded.id,
  platform: "ios",
  track: "production",
  storeProvider: "apple_store",
  externalReleaseId: null,
  status: "ready",
  submittedByStaffProfileId: null,
  submittedAt: null,
  releasedAt: null,
  rejectionReason: null,
  createdAt,
};
const submitted = {
  ...ready,
  status: "submitted",
  submittedByStaffProfileId: "staff-1",
  submittedAt: createdAt,
};
const released = { ...submitted, status: "released", releasedAt: later };

describe("Mobile app profiles", () => {
  it("accepts an active profile with two locales and platforms", () => {
    expect(MobileAppProfileSchema.parse(profile)).toEqual(profile);
    expect(MobileAppProfileSchema.parse({ ...profile, appName: " Academy " }).appName).toBe(
      "Academy",
    );
  });
  it.each([
    { colour: "blue" },
    { defaultLocale: "hi-IN" },
    { locales: ["en-IN", "en-IN"] },
    { platforms: ["ios", "ios"] },
    { platforms: [] },
    { bundleId: "MyApp" },
    { bundleId: "com.app" },
    { bundleId: `org.example.${"a".repeat(145)}` },
    { appName: "a".repeat(31) },
    { shortName: "a".repeat(13) },
    { updatedAt: earlier },
  ])("rejects invalid profiles (%j)", (changes) => {
    expect(MobileAppProfileSchema.safeParse({ ...profile, ...changes }).success).toBe(false);
  });
});

describe("Mobile app signing key references", () => {
  it.each([
    key,
    { ...key, status: "rotated", rotatedAt: later },
    { ...key, status: "revoked", rotatedAt: createdAt },
  ])("accepts key lifecycle states", (value) => {
    expect(MobileAppSigningKeyRefSchema.parse(value)).toEqual(value);
  });
  it.each([
    { privateKey: "unexpected" },
    { password: "unexpected" },
    { secretHash: "unexpected" },
    { openBaoPath: "unexpected" },
    { fingerprintSha256: "a".repeat(63) },
    { fingerprintSha256: "A".repeat(64) },
    { status: "rotated" },
    { rotatedAt: later },
    { status: "revoked", rotatedAt: earlier },
  ])("rejects invalid key references (%j)", (changes) => {
    expect(MobileAppSigningKeyRefSchema.safeParse({ ...key, ...changes }).success).toBe(false);
  });
});

describe("Mobile app builds", () => {
  it.each([
    queued,
    succeeded,
    failed,
    { ...queued, status: "building" },
    { ...queued, status: "cancelled", finishedAt: later },
  ])("accepts build lifecycle states", (value) => {
    expect(MobileAppBuildSchema.parse(value)).toEqual(value);
  });
  it.each([
    { ...queued, extra: true },
    { ...queued, artifactFileId: "artifact-1" },
    { ...queued, failureKey: failed.failureKey },
    { ...queued, finishedAt: later },
    { ...queued, buildNumber: 0 },
    { ...queued, buildNumber: 1.5 },
    { ...queued, version: "1.0" },
    { ...queued, pwaVersion: "invalid" },
    { ...succeeded, artifactFileId: null },
    { ...succeeded, finishedAt: earlier },
    { ...succeeded, finishedAt: null },
    { ...failed, failureKey: null },
    { ...failed, failureKey: "raw error" },
  ])("rejects invalid builds (%j)", (value) => {
    expect(MobileAppBuildSchema.safeParse(value).success).toBe(false);
  });
});

describe("Mobile app store listings", () => {
  it("accepts a listing with three screenshots", () => {
    expect(MobileAppStoreListingSchema.parse(listing)).toEqual(listing);
  });
  it.each([
    { extra: true },
    { privacyPolicyUrl: "http://example.org/privacy" },
    { supportUrl: "http://example.org/support" },
    { screenshotFileIds: ["screen-1"] },
    { screenshotFileIds: ["screen-1", "screen-1"] },
    { screenshotFileIds: Array.from({ length: 11 }, (_, i) => `screen-${i}`) },
    { title: " " },
    { shortDescription: "a".repeat(81) },
    { description: "a".repeat(4001) },
  ])("rejects invalid listings (%j)", (changes) => {
    expect(MobileAppStoreListingSchema.safeParse({ ...listing, ...changes }).success).toBe(false);
  });
});

describe("Mobile app releases", () => {
  it.each([
    ready,
    submitted,
    released,
    { ...submitted, status: "in_review", track: "beta" },
    { ...submitted, status: "withdrawn", track: "internal" },
    { ...submitted, status: "rejected", rejectionReason: "Listing needs revision" },
  ])("accepts release lifecycle states", (value) => {
    expect(MobileAppReleaseSchema.parse(value)).toEqual(value);
  });
  it.each([
    { ...ready, extra: true },
    { ...ready, storeProvider: "Apple Store" },
    { ...ready, submittedAt: createdAt },
    { ...ready, submittedByStaffProfileId: "staff-1" },
    { ...submitted, submittedByStaffProfileId: null },
    { ...submitted, submittedAt: null },
    { ...submitted, releasedAt: later },
    { ...submitted, status: "rejected" },
    { ...submitted, rejectionReason: "unexpected" },
    { ...released, releasedAt: null },
    { ...released, releasedAt: earlier },
    { ...ready, externalReleaseId: " " },
  ])("rejects invalid releases (%j)", (value) => {
    expect(MobileAppReleaseSchema.safeParse(value).success).toBe(false);
  });
});
