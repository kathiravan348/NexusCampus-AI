import { z } from "zod";
import { IdSchema, LocaleSchema, NameSchema, UtcDateTimeSchema } from "./common";
import { SemverSchema } from "./control/shared";
import { MessageKeySchema } from "./studio";
import { HttpsUrlSchema } from "./website";

const at = (value: string) => Date.parse(value);
const trimmed = (max: number) => z.string().trim().min(1).max(max);
const unique = (values: readonly unknown[]) => new Set(values).size === values.length;
const issue = (ctx: z.RefinementCtx, path: string, message: string) =>
  ctx.addIssue({ code: "custom", path: [path], message });

export const MobileAppPlatformSchema = z.enum(["ios", "android"]);
export type MobileAppPlatform = z.infer<typeof MobileAppPlatformSchema>;

export const MobileAppReleaseTrackSchema = z.enum(["internal", "beta", "production"]);
export type MobileAppReleaseTrack = z.infer<typeof MobileAppReleaseTrackSchema>;

/** One profile per institution, branded from its M02 theme. */
export const MobileAppProfileSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    institutionId: IdSchema,
    appName: NameSchema.max(30),
    shortName: NameSchema.max(12),
    bundleId: z
      .string()
      .max(155)
      .regex(/^[a-z][a-z0-9]*(\.[a-z][a-z0-9_]*){2,}$/),
    themeId: IdSchema,
    iconFileId: IdSchema,
    siteId: IdSchema.nullable(),
    defaultLocale: LocaleSchema,
    locales: z.array(LocaleSchema).min(1).max(10),
    platforms: z.array(MobileAppPlatformSchema).min(1).max(2),
    status: z.enum(["draft", "active", "retired"]),
    createdAt: UtcDateTimeSchema,
    updatedAt: UtcDateTimeSchema,
  })
  .superRefine((profile, ctx) => {
    if (!unique(profile.locales)) issue(ctx, "locales", "Locales must be unique");
    if (!profile.locales.includes(profile.defaultLocale)) {
      issue(ctx, "defaultLocale", "Default locale must be in locales");
    }
    if (!unique(profile.platforms)) issue(ctx, "platforms", "Platforms must be unique");
    if (at(profile.updatedAt) < at(profile.createdAt)) {
      issue(ctx, "updatedAt", "updatedAt is before createdAt");
    }
  });
export type MobileAppProfile = z.infer<typeof MobileAppProfileSchema>;

/**
 * The key and its password live only in OpenBao. No shape carries key material,
 * a password, a hash of a secret or an OpenBao path.
 */
export const MobileAppSigningKeyRefSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    profileId: IdSchema,
    platform: MobileAppPlatformSchema,
    keyId: IdSchema,
    fingerprintSha256: z.string().regex(/^[0-9a-f]{64}$/),
    status: z.enum(["active", "rotated", "revoked"]),
    createdAt: UtcDateTimeSchema,
    rotatedAt: UtcDateTimeSchema.nullable(),
  })
  .superRefine((key, ctx) => {
    if ((key.status !== "active") !== (key.rotatedAt !== null)) {
      issue(ctx, "rotatedAt", "rotatedAt is set iff rotated or revoked");
    }
    if (key.rotatedAt !== null && at(key.rotatedAt) < at(key.createdAt)) {
      issue(ctx, "rotatedAt", "rotatedAt is before createdAt");
    }
  });
export type MobileAppSigningKeyRef = z.infer<typeof MobileAppSigningKeyRefSchema>;

/** Build request and lifecycle for an application built from the PWA. */
export const MobileAppBuildSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    profileId: IdSchema,
    platform: MobileAppPlatformSchema,
    version: SemverSchema,
    buildNumber: z.int().min(1),
    pwaVersion: SemverSchema,
    signingKeyId: IdSchema,
    requestedByStaffProfileId: IdSchema,
    status: z.enum(["queued", "building", "succeeded", "failed", "cancelled"]),
    artifactFileId: IdSchema.nullable(),
    failureKey: MessageKeySchema.nullable(),
    requestedAt: UtcDateTimeSchema,
    finishedAt: UtcDateTimeSchema.nullable(),
  })
  .superRefine((build, ctx) => {
    if ((build.status === "succeeded") !== (build.artifactFileId !== null)) {
      issue(ctx, "artifactFileId", "artifactFileId is set iff succeeded");
    }
    if ((build.status === "failed") !== (build.failureKey !== null)) {
      issue(ctx, "failureKey", "failureKey is set iff failed");
    }
    const finished = build.status !== "queued" && build.status !== "building";
    if (finished !== (build.finishedAt !== null)) {
      issue(ctx, "finishedAt", "finishedAt is set iff succeeded, failed or cancelled");
    }
    if (build.finishedAt !== null && at(build.finishedAt) < at(build.requestedAt)) {
      issue(ctx, "finishedAt", "finishedAt is before requestedAt");
    }
  });
export type MobileAppBuild = z.infer<typeof MobileAppBuildSchema>;

/** Institutional content only; screenshots use demo data (D216 rule 10). */
export const MobileAppStoreListingSchema = z
  .strictObject({
    id: IdSchema,
    profileId: IdSchema,
    platform: MobileAppPlatformSchema,
    locale: LocaleSchema,
    title: trimmed(30),
    shortDescription: trimmed(80),
    description: trimmed(4000),
    privacyPolicyUrl: HttpsUrlSchema,
    supportUrl: HttpsUrlSchema,
    screenshotFileIds: z.array(IdSchema).min(2).max(10),
    updatedAt: UtcDateTimeSchema,
  })
  .superRefine((listing, ctx) => {
    if (!unique(listing.screenshotFileIds)) {
      issue(ctx, "screenshotFileIds", "Screenshot file ids must be unique");
    }
  });
export type MobileAppStoreListing = z.infer<typeof MobileAppStoreListingSchema>;

/** A person submits a build; nothing is sent to a store automatically. */
export const MobileAppReleaseSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    buildId: IdSchema,
    platform: MobileAppPlatformSchema,
    track: MobileAppReleaseTrackSchema,
    storeProvider: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/),
    externalReleaseId: trimmed(200).nullable(),
    status: z.enum(["ready", "submitted", "in_review", "released", "rejected", "withdrawn"]),
    submittedByStaffProfileId: IdSchema.nullable(),
    submittedAt: UtcDateTimeSchema.nullable(),
    releasedAt: UtcDateTimeSchema.nullable(),
    rejectionReason: trimmed(500).nullable(),
    createdAt: UtcDateTimeSchema,
  })
  .superRefine((release, ctx) => {
    const submitted = release.status !== "ready";
    if (submitted !== (release.submittedByStaffProfileId !== null)) {
      issue(ctx, "submittedByStaffProfileId", "Submitter is set iff status is not ready");
    }
    if (submitted !== (release.submittedAt !== null)) {
      issue(ctx, "submittedAt", "submittedAt is set iff status is not ready");
    }
    if ((release.status === "released") !== (release.releasedAt !== null)) {
      issue(ctx, "releasedAt", "releasedAt is set iff released");
    }
    if (
      release.releasedAt !== null &&
      release.submittedAt !== null &&
      at(release.releasedAt) < at(release.submittedAt)
    ) {
      issue(ctx, "releasedAt", "releasedAt is before submittedAt");
    }
    if ((release.status === "rejected") !== (release.rejectionReason !== null)) {
      issue(ctx, "rejectionReason", "rejectionReason is set iff rejected");
    }
  });
export type MobileAppRelease = z.infer<typeof MobileAppReleaseSchema>;

/** What an institution may change about its app; the app id and platforms are fixed (D275). */
export const MobileAppProfileInputSchema = z.strictObject({
  appName: NameSchema.max(30),
  shortName: NameSchema.max(12),
  defaultLocale: LocaleSchema,
});
export type MobileAppProfileInput = z.infer<typeof MobileAppProfileInputSchema>;

export const MobileAppStatusInputSchema = z.strictObject({ status: z.enum(["active", "retired"]) });
export type MobileAppStatusInput = z.infer<typeof MobileAppStatusInputSchema>;

export const MobileAppStoreListingInputSchema = z.strictObject({
  title: trimmed(30),
  shortDescription: trimmed(80),
  description: trimmed(4000),
  privacyPolicyUrl: HttpsUrlSchema,
  supportUrl: HttpsUrlSchema,
});
export type MobileAppStoreListingInput = z.infer<typeof MobileAppStoreListingInputSchema>;

/** Asks for a build. The server gives its number, web version and signing key. */
export const MobileAppBuildInputSchema = z.strictObject({
  profileId: IdSchema,
  platform: MobileAppPlatformSchema,
  version: z.string().regex(/^\d{1,4}\.\d{1,4}\.\d{1,4}$/),
});
export type MobileAppBuildInput = z.infer<typeof MobileAppBuildInputSchema>;

/** Sends a finished build to one track, in the sender's name. */
export const MobileAppReleaseInputSchema = z.strictObject({
  buildId: IdSchema,
  track: MobileAppReleaseTrackSchema,
});
export type MobileAppReleaseInput = z.infer<typeof MobileAppReleaseInputSchema>;

/** Replaces a key; a leaked one is withdrawn. No request or answer carries key material. */
export const MobileAppKeyReplaceInputSchema = z.strictObject({ leaked: z.boolean() });
export type MobileAppKeyReplaceInput = z.infer<typeof MobileAppKeyReplaceInputSchema>;
