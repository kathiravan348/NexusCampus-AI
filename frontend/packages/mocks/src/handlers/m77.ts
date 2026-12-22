import {
  MobileAppBuildSchema,
  MobileAppPlatformSchema,
  MobileAppProfileSchema,
  MobileAppReleaseSchema,
  MobileAppReleaseTrackSchema,
  MobileAppSigningKeyRefSchema,
  MobileAppStoreListingSchema,
  pageSchema,
} from "@nexus/contracts";
import { ApiFailure, ofTenant } from "../context";
import { mockDb } from "../db";
import { get, list, param, type RouteContext } from "./route";

/**
 * M77 white-label app read handlers (NEX-760, D216 rule 7, D244). Signing keys are references only: key material has
 * no route. Store listings carry no tenant id, so they are always limited through the tenant's own app profiles.
 */

const SIGN = ["m77.apps.manage", "m77.releases.submit"] as const;
const READ = { module: "M77", permission: ["m77.apps.read", ...SIGN] } as const;
const KEYS = { module: "M77", permission: SIGN } as const;

function oneOf<T extends string>(url: URL, key: string, options: readonly T[]): T | null {
  const value = param(url, key);
  if (value === null) return null;
  const known = options.find((option) => option === value);
  if (known === undefined) {
    throw new ApiFailure("invalid_request", [{ path: key, message: "Unknown value" }]);
  }
  return known;
}

/** The profile ids a request may read: the tenant's own, or the one named in the query (any other → 404). */
function profileIds(ctx: RouteContext): ReadonlySet<string> {
  const own = new Set(ofTenant(mockDb.mobileAppProfiles, ctx.viewer.tenantId).map((row) => row.id));
  const id = param(ctx.url, "profileId");
  if (id === null) return own;
  if (!own.has(id)) throw new ApiFailure("not_found");
  return new Set([id]);
}

function buildsOf(ctx: RouteContext) {
  const ids = profileIds(ctx);
  return ofTenant(mockDb.mobileAppBuilds, ctx.viewer.tenantId).filter((row) =>
    ids.has(row.profileId),
  );
}

export const m77Handlers = [
  get("/mobile-app-profiles", READ, (ctx) => {
    const status = oneOf(ctx.url, "status", MobileAppProfileSchema.shape.status.options);
    const rows = ofTenant(mockDb.mobileAppProfiles, ctx.viewer.tenantId).filter(
      (row) => status === null || row.status === status,
    );
    return list(ctx, rows, pageSchema(MobileAppProfileSchema));
  }),
  get("/mobile-app-builds", READ, (ctx) => {
    const status = oneOf(ctx.url, "status", MobileAppBuildSchema.shape.status.options);
    const rows = buildsOf(ctx).filter((row) => status === null || row.status === status);
    return list(ctx, rows, pageSchema(MobileAppBuildSchema));
  }),
  get("/mobile-app-listings", READ, (ctx) => {
    const ids = profileIds(ctx);
    const platform = oneOf(ctx.url, "platform", MobileAppPlatformSchema.options);
    const rows = mockDb.mobileAppListings.filter(
      (row) => ids.has(row.profileId) && (platform === null || row.platform === platform),
    );
    return list(ctx, rows, pageSchema(MobileAppStoreListingSchema));
  }),
  get("/mobile-app-releases", READ, (ctx) => {
    const builds = new Set(buildsOf(ctx).map((row) => row.id));
    const track = oneOf(ctx.url, "track", MobileAppReleaseTrackSchema.options);
    const rows = ofTenant(mockDb.mobileAppReleases, ctx.viewer.tenantId).filter(
      (row) => builds.has(row.buildId) && (track === null || row.track === track),
    );
    return list(ctx, rows, pageSchema(MobileAppReleaseSchema));
  }),
  get("/mobile-app-signing-keys", KEYS, (ctx) => {
    const ids = profileIds(ctx);
    const status = oneOf(ctx.url, "status", MobileAppSigningKeyRefSchema.shape.status.options);
    const rows = ofTenant(mockDb.mobileAppSigningKeys, ctx.viewer.tenantId).filter(
      (row) => ids.has(row.profileId) && (status === null || row.status === status),
    );
    return list(ctx, rows, pageSchema(MobileAppSigningKeyRefSchema));
  }),
];
