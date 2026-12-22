import type {
  MobileAppBuild,
  MobileAppProfile,
  MobileAppRelease,
  MobileAppSigningKeyRef,
  MobileAppStoreListing,
} from "../../../contracts/src/mobile-apps";
import { INSTITUTION, TENANT, THEME } from "./ids";
import { APP_BUILD, APP_KEY, APP_LISTING, APP_PROFILE, APP_RELEASE } from "./ids-stage7-apps";
import { WEB_SITE } from "./ids-stage7-website";
import { GATE_STAFF } from "./visitors-gate";

const oldKeyCreatedAt = "2026-11-02T09:00:00Z";
const oldKeyRotatedAt = "2026-12-01T09:00:00Z";
const createdAt = "2026-12-14T09:00:00Z";
const keyCreatedAt = "2026-12-14T10:00:00Z";
const updatedAt = "2026-12-15T09:00:00Z";
const buildRequestedAt = "2026-12-16T09:00:00Z";
const buildFinishedAt = "2026-12-16T09:20:00Z";
const keyRevokedAt = "2026-12-17T09:00:00Z";
const releaseCreatedAt = "2026-12-17T10:00:00Z";
const submittedAt = "2026-12-18T09:00:00Z";
const releasedAt = "2026-12-19T09:00:00Z";
const secondBuildAt = "2026-12-21T09:00:00Z";
const secondFinishedAt = "2026-12-21T09:12:00Z";

type ProfileInput = Pick<MobileAppProfile, "appName" | "siteId" | "platforms" | "status"> & {
  shortName?: string;
  locales: [MobileAppProfile["defaultLocale"], ...MobileAppProfile["locales"]];
};

/** A profile with its tenant's own institution and theme; the first locale is the default. */
const profile = (
  key: keyof typeof APP_PROFILE,
  institution: keyof typeof INSTITUTION & keyof typeof THEME,
  row: ProfileInput,
): MobileAppProfile => ({
  shortName: row.appName,
  ...row,
  id: APP_PROFILE[key],
  tenantId: TENANT[key],
  institutionId: INSTITUTION[institution],
  bundleId: `org.example.${key.toLowerCase()}.app`,
  themeId: THEME[institution],
  iconFileId: `fil-m77-icon-${key.toLowerCase()}`,
  defaultLocale: row.locales[0],
  createdAt,
  updatedAt,
});

export const APP_PROFILES: readonly MobileAppProfile[] = [
  profile("littleSteps", "littleSteps", {
    appName: "Little Steps",
    siteId: WEB_SITE.littleSteps,
    locales: ["en-IN"],
    platforms: ["android"],
    status: "active",
  }),
  profile("riverside", "riversideSchool", {
    appName: "Riverside School",
    shortName: "Riverside",
    siteId: WEB_SITE.riversideSchool,
    locales: ["hi-IN", "en-IN"],
    platforms: ["ios", "android"],
    status: "active",
  }),
  profile("northbridge", "northbridge", {
    appName: "Northbridge",
    siteId: null,
    locales: ["en-US"],
    platforms: ["ios"],
    status: "draft",
  }),
  profile("apex", "apex", {
    appName: "Apex",
    siteId: WEB_SITE.apex,
    locales: ["ta-IN", "en-IN"],
    platforms: ["android"],
    status: "draft",
  }),
  profile("harmony", "harmony", {
    appName: "Harmony",
    siteId: WEB_SITE.harmony,
    locales: ["en-SG"],
    platforms: ["android"],
    status: "retired",
  }),
];

const rv = { tenantId: TENANT.riverside, profileId: APP_PROFILE.riverside } as const;
const ls = { tenantId: TENANT.littleSteps, profileId: APP_PROFILE.littleSteps } as const;
const hm = { tenantId: TENANT.harmony, profileId: APP_PROFILE.harmony } as const;

/** References only: the key itself never appears here. The fingerprints are obvious filler. */
const activeKey = (keyNumber: number) =>
  ({
    keyId: `demo-app-key-${keyNumber}`,
    fingerprintSha256: `${keyNumber}`.repeat(64),
    status: "active",
    createdAt: keyCreatedAt,
    rotatedAt: null,
  }) as const;

export const APP_KEYS: readonly MobileAppSigningKeyRef[] = [
  { id: APP_KEY.rvIos, ...rv, platform: "ios", ...activeKey(1) },
  { id: APP_KEY.rvAndroid, ...rv, platform: "android", ...activeKey(2) },
  {
    id: APP_KEY.rvAndroidOld,
    ...rv,
    platform: "android",
    ...activeKey(3),
    status: "rotated",
    createdAt: oldKeyCreatedAt,
    rotatedAt: oldKeyRotatedAt,
  },
  { id: APP_KEY.lsAndroid, ...ls, platform: "android", ...activeKey(4) },
  {
    id: APP_KEY.hmAndroid,
    ...hm,
    platform: "android",
    ...activeKey(5),
    status: "revoked",
    rotatedAt: keyRevokedAt,
  },
];

const rvIos = {
  ...rv,
  platform: "ios",
  signingKeyId: APP_KEY.rvIos,
  requestedByStaffProfileId: GATE_STAFF.rv,
} as const;
const rvAndroid = {
  ...rv,
  platform: "android",
  signingKeyId: APP_KEY.rvAndroid,
  requestedByStaffProfileId: GATE_STAFF.rv,
} as const;
const lsAndroid = {
  ...ls,
  platform: "android",
  signingKeyId: APP_KEY.lsAndroid,
  requestedByStaffProfileId: GATE_STAFF.ls,
} as const;

/** The first build of an app, and a later one; the status fields are set per row. */
const firstBuild = {
  version: "1.0.0",
  buildNumber: 1,
  pwaVersion: "7.0.0",
  artifactFileId: null,
  failureKey: null,
  requestedAt: buildRequestedAt,
  finishedAt: buildFinishedAt,
} as const;
const succeeded = (file: string) =>
  ({ ...firstBuild, status: "succeeded", artifactFileId: `fil-m77-build-${file}` }) as const;
const secondBuild = {
  ...firstBuild,
  version: "1.1.0",
  buildNumber: 2,
  requestedAt: secondBuildAt,
  finishedAt: null,
} as const;

export const APP_BUILDS: readonly MobileAppBuild[] = [
  { id: APP_BUILD.rvIos1, ...rvIos, ...succeeded("rv-ios-1") },
  { id: APP_BUILD.rvIos2, ...rvIos, ...secondBuild, status: "building" },
  { id: APP_BUILD.rvAndroid1, ...rvAndroid, ...succeeded("rv-android-1") },
  { id: APP_BUILD.rvAndroid2, ...rvAndroid, ...secondBuild, status: "queued" },
  { id: APP_BUILD.lsAndroid1, ...lsAndroid, ...succeeded("ls-android-1") },
  {
    id: APP_BUILD.lsAndroid2,
    ...lsAndroid,
    ...secondBuild,
    version: "1.0.1",
    status: "failed",
    failureKey: "m77.build.failure.signing",
    finishedAt: secondFinishedAt,
  },
  {
    id: APP_BUILD.hmAndroid1,
    ...hm,
    platform: "android",
    signingKeyId: APP_KEY.hmAndroid,
    requestedByStaffProfileId: GATE_STAFF.hm,
    ...firstBuild,
    status: "cancelled",
  },
];

const listing = (app: "rv" | "ls", shots: number) => ({
  profileId: app === "rv" ? APP_PROFILE.riverside : APP_PROFILE.littleSteps,
  privacyPolicyUrl: `https://www.example.org/${app}/privacy`,
  supportUrl: `https://www.example.org/${app}/support`,
  screenshotFileIds: Array.from(
    { length: shots },
    (_, index) => `fil-m77-shot-${app}-${index + 1}`,
  ),
  updatedAt,
});
const rvEnglish = {
  locale: "en-IN",
  title: "Riverside School",
  shortDescription: "Timetable, notices and homework in one place.",
  description:
    "See the timetable, read notices and follow homework. Works offline for recent pages.",
};

export const APP_LISTINGS: readonly MobileAppStoreListing[] = [
  {
    id: APP_LISTING.rvIosHi,
    platform: "ios",
    locale: "hi-IN",
    title: "रिवरसाइड विद्यालय",
    shortDescription: "समय-सारणी, सूचनाएँ और गृहकार्य एक ही जगह।",
    description: "समय-सारणी देखें, सूचनाएँ पढ़ें और गृहकार्य पर नज़र रखें।",
    ...listing("rv", 3),
  },
  { id: APP_LISTING.rvIosEn, platform: "ios", ...rvEnglish, ...listing("rv", 3) },
  { id: APP_LISTING.rvAndroidEn, platform: "android", ...rvEnglish, ...listing("rv", 2) },
  {
    id: APP_LISTING.lsAndroidEn,
    platform: "android",
    locale: "en-IN",
    title: "Little Steps",
    shortDescription: "Daily updates and notices from the centre.",
    description: "Read notices and daily updates from the early years centre.",
    ...listing("ls", 2),
  },
];

/** A person submits every release; `ready` waits for that person. */
const ready = {
  storeProvider: "demo_store",
  externalReleaseId: null,
  status: "ready",
  submittedByStaffProfileId: null,
  submittedAt: null,
  releasedAt: null,
  rejectionReason: null,
  createdAt: releaseCreatedAt,
} as const;
const sent = (releaseNumber: number, staffProfileId: string) => ({
  ...ready,
  externalReleaseId: `demo-release-${releaseNumber}`,
  submittedByStaffProfileId: staffProfileId,
  submittedAt,
});
const rvIosBuild = { tenantId: rv.tenantId, buildId: APP_BUILD.rvIos1, platform: "ios" } as const;
const rvAndroidBuild = {
  tenantId: rv.tenantId,
  buildId: APP_BUILD.rvAndroid1,
  platform: "android",
} as const;

export const APP_RELEASES: readonly MobileAppRelease[] = [
  {
    id: APP_RELEASE.rvIosInternal,
    ...rvIosBuild,
    track: "internal",
    ...sent(1, GATE_STAFF.rvLead),
    status: "released",
    releasedAt,
  },
  {
    id: APP_RELEASE.rvIosBeta,
    ...rvIosBuild,
    track: "beta",
    ...sent(2, GATE_STAFF.rvLead),
    status: "submitted",
  },
  { id: APP_RELEASE.rvIosProduction, ...rvIosBuild, track: "production", ...ready },
  {
    id: APP_RELEASE.rvAndroidInternal,
    ...rvAndroidBuild,
    track: "internal",
    ...sent(3, GATE_STAFF.rvLead),
    status: "withdrawn",
  },
  {
    id: APP_RELEASE.rvAndroidBeta,
    ...rvAndroidBuild,
    track: "beta",
    ...sent(4, GATE_STAFF.rvLead),
    status: "rejected",
    rejectionReason: "The screenshots do not match the current version.",
  },
  {
    id: APP_RELEASE.lsAndroidProduction,
    tenantId: TENANT.littleSteps,
    buildId: APP_BUILD.lsAndroid1,
    platform: "android",
    track: "production",
    ...sent(5, GATE_STAFF.ls),
    status: "in_review",
  },
];
