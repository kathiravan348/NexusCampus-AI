import {
  MobileAppBuildInputSchema,
  MobileAppBuildSchema,
  MobileAppProfileInputSchema,
  MobileAppProfileSchema,
  MobileAppStatusInputSchema,
  MobileAppStoreListingInputSchema,
  MobileAppStoreListingSchema,
  type MobileAppBuild,
  type MobileAppProfile,
} from "@nexus/contracts";
import { ApiFailure } from "../context";
import { mockDb } from "../db";
import { onlineWrite, ownRow, replaceRow, type OnlineWriteResult } from "./online-write";
import { found } from "./route";
import { newId } from "./write";

/** M77 an institution's app, its store texts and its builds (NEX-769, D275). */
const MANAGE = { module: "M77", permission: "m77.apps.manage" } as const;

/** The web version that a new build carries. */
const WEB_VERSION = "7.0.0";

export const underWay = (build: MobileAppBuild) =>
  build.status === "queued" || build.status === "building";

const cancelled = (build: MobileAppBuild, now: string) =>
  MobileAppBuildSchema.parse({ ...build, status: "cancelled", finishedAt: now });

/** Compares `1.10.0` with `1.9.0` by number; a suffix does not count. */
function isHigher(version: string, than: string): boolean {
  const parts = (value: string) => value.split("-")[0]!.split(".").map(Number);
  const [a, b] = [parts(version), parts(than)];
  const at = a.findIndex((part, index) => part !== b[index]);
  return at !== -1 && a[at]! > b[at]!;
}

function changeProfile(
  old: MobileAppProfile,
  values: Partial<MobileAppProfile>,
  now: string,
): OnlineWriteResult {
  const row = MobileAppProfileSchema.parse({ ...old, ...values, updatedAt: now });
  return {
    row,
    targetType: "mobileAppProfile",
    fields: Object.keys(values),
    apply: () => {
      mockDb.mobileAppProfiles = replaceRow(mockDb.mobileAppProfiles, row);
      if (row.status !== "retired") return;
      mockDb.mobileAppBuilds = mockDb.mobileAppBuilds.map((build) =>
        build.profileId === row.id && underWay(build) ? cancelled(build, now) : build,
      );
    },
  };
}

export const m77WriteHandlers = [
  onlineWrite("patch", "/mobile-app-profiles/:id", MANAGE, ({ viewer, id, now, input }) => {
    const values = input(MobileAppProfileInputSchema);
    const old = ownRow(mockDb.mobileAppProfiles, viewer, id);
    if (old.status === "retired") throw new ApiFailure("conflict");
    if (!old.locales.includes(values.defaultLocale)) {
      throw new ApiFailure("invalid_request", [
        { path: "defaultLocale", message: "Invalid value" },
      ]);
    }
    return changeProfile(old, values, now);
  }),
  onlineWrite("post", "/mobile-app-profiles/:id/status", MANAGE, ({ viewer, id, now, input }) => {
    const { status } = input(MobileAppStatusInputSchema);
    const old = ownRow(mockDb.mobileAppProfiles, viewer, id);
    const from = status === "active" ? "draft" : "active";
    if (old.status !== from) throw new ApiFailure("conflict");
    return changeProfile(old, { status }, now);
  }),
  onlineWrite("patch", "/mobile-app-listings/:id", MANAGE, ({ viewer, id, now, input }) => {
    const values = input(MobileAppStoreListingInputSchema);
    const old = found(mockDb.mobileAppListings.find((row) => row.id === id));
    // A store page has no tenant id: it is the viewer's own only through its app.
    const profile = ownRow(mockDb.mobileAppProfiles, viewer, old.profileId);
    if (profile.status === "retired") throw new ApiFailure("conflict");
    const row = MobileAppStoreListingSchema.parse({ ...old, ...values, updatedAt: now });
    return {
      row,
      targetType: "mobileAppListing",
      fields: Object.keys(values),
      apply: () => {
        mockDb.mobileAppListings = replaceRow(mockDb.mobileAppListings, row);
      },
    };
  }),
  onlineWrite("post", "/mobile-app-builds", MANAGE, ({ viewer, staffId, now, input }) => {
    const { profileId, platform, version } = input(MobileAppBuildInputSchema);
    const profile = ownRow(mockDb.mobileAppProfiles, viewer, profileId);
    const mine = (row: { readonly profileId: string; readonly platform: string }) =>
      row.profileId === profileId && row.platform === platform;
    const before = mockDb.mobileAppBuilds.filter(mine);
    const key = mockDb.mobileAppSigningKeys.find((row) => mine(row) && row.status === "active");
    if (
      profile.status !== "active" ||
      !profile.platforms.includes(platform) ||
      !key ||
      before.some((build) => underWay(build) || !isHigher(version, build.version))
    ) {
      throw new ApiFailure("conflict");
    }
    const row = MobileAppBuildSchema.parse({
      id: newId("app-build"),
      tenantId: viewer.tenantId,
      profileId,
      platform,
      version,
      buildNumber: Math.max(0, ...before.map(({ buildNumber }) => buildNumber)) + 1,
      pwaVersion: WEB_VERSION,
      signingKeyId: key.id,
      requestedByStaffProfileId: staffId,
      status: "queued",
      artifactFileId: null,
      failureKey: null,
      requestedAt: now,
      finishedAt: null,
    });
    return {
      row,
      status: 201,
      targetType: "mobileAppBuild",
      fields: ["platform", "version", "signingKeyId", "status"],
      apply: () => {
        mockDb.mobileAppBuilds.push(row);
      },
    };
  }),
  onlineWrite("post", "/mobile-app-builds/:id/cancel", MANAGE, ({ viewer, id, now }) => {
    const old = ownRow(mockDb.mobileAppBuilds, viewer, id);
    if (!underWay(old)) throw new ApiFailure("conflict");
    const row = cancelled(old, now);
    return {
      row,
      targetType: "mobileAppBuild",
      fields: ["status", "finishedAt"],
      apply: () => {
        mockDb.mobileAppBuilds = replaceRow(mockDb.mobileAppBuilds, row);
      },
    };
  }),
];
