import {
  MobileAppKeyReplaceInputSchema,
  MobileAppReleaseInputSchema,
  MobileAppReleaseSchema,
  MobileAppSigningKeyRefSchema,
} from "@nexus/contracts";
import { ApiFailure } from "../context";
import { mockDb } from "../db";
import { underWay } from "./m77-writes";
import { onlineWrite, ownRow, replaceRow } from "./online-write";
import { newId } from "./write";

/** M77 sending a build to a store and replacing a signing key (NEX-769, D275). Keys are references only. */
const SUBMIT = { module: "M77", permission: "m77.releases.submit" } as const;

/** Filler in the shape of a fingerprint; the real one is made where the key is made, in OpenBao. */
const newFingerprint = () =>
  `${crypto.randomUUID()}${crypto.randomUUID()}`.replaceAll("-", "").toLowerCase();

export const m77ReleaseHandlers = [
  onlineWrite("post", "/mobile-app-releases", SUBMIT, ({ viewer, staffId, now, input }) => {
    const { buildId, track } = input(MobileAppReleaseInputSchema);
    const build = ownRow(mockDb.mobileAppBuilds, viewer, buildId);
    const profile = ownRow(mockDb.mobileAppProfiles, viewer, build.profileId);
    const key = mockDb.mobileAppSigningKeys.find((row) => row.id === build.signingKeyId);
    const listed = mockDb.mobileAppListings.some(
      (row) => row.profileId === build.profileId && row.platform === build.platform,
    );
    const releases = mockDb.mobileAppReleases.filter((row) => row.buildId === buildId);
    const waiting = releases.find((row) => row.track === track && row.status === "ready");
    const sent = releases.some(
      (row) => row.track === track && ["submitted", "in_review", "released"].includes(row.status),
    );
    const tested = releases.some((row) => row.track !== "production" && row.status === "released");
    if (
      build.status !== "succeeded" ||
      profile.status !== "active" ||
      key === undefined ||
      key.status === "revoked" ||
      sent ||
      (track === "production" && !(tested && listed))
    ) {
      throw new ApiFailure("conflict");
    }
    const row = MobileAppReleaseSchema.parse({
      id: waiting?.id ?? newId("app-release"),
      tenantId: viewer.tenantId,
      buildId,
      platform: build.platform,
      track,
      storeProvider: waiting?.storeProvider ?? "demo_store",
      externalReleaseId: null,
      status: "submitted",
      submittedByStaffProfileId: staffId,
      submittedAt: now,
      releasedAt: null,
      rejectionReason: null,
      createdAt: waiting?.createdAt ?? now,
    });
    return {
      row,
      status: 201,
      targetType: "mobileAppRelease",
      fields: ["buildId", "track", "status", "submittedByStaffProfileId"],
      apply: () => {
        mockDb.mobileAppReleases = waiting
          ? replaceRow(mockDb.mobileAppReleases, row)
          : [...mockDb.mobileAppReleases, row];
      },
    };
  }),
  onlineWrite("post", "/mobile-app-releases/:id/withdraw", SUBMIT, ({ viewer, id }) => {
    const old = ownRow(mockDb.mobileAppReleases, viewer, id);
    if (old.status !== "submitted" && old.status !== "in_review") throw new ApiFailure("conflict");
    const row = MobileAppReleaseSchema.parse({ ...old, status: "withdrawn" });
    return {
      row,
      targetType: "mobileAppRelease",
      fields: ["status"],
      apply: () => {
        mockDb.mobileAppReleases = replaceRow(mockDb.mobileAppReleases, row);
      },
    };
  }),
  onlineWrite("post", "/mobile-app-signing-keys/:id/replace", SUBMIT, (ctx) => {
    const { viewer, id, now } = ctx;
    const { leaked } = ctx.input(MobileAppKeyReplaceInputSchema);
    const old = ownRow(mockDb.mobileAppSigningKeys, viewer, id);
    const busy = mockDb.mobileAppBuilds.some((row) => row.signingKeyId === id && underWay(row));
    if (old.status !== "active" || busy) throw new ApiFailure("conflict");
    const ended = MobileAppSigningKeyRefSchema.parse({
      ...old,
      status: leaked ? "revoked" : "rotated",
      rotatedAt: now,
    });
    const row = MobileAppSigningKeyRefSchema.parse({
      ...old,
      id: newId("app-key"),
      keyId: newId("app-key-ref"),
      fingerprintSha256: newFingerprint(),
      createdAt: now,
    });
    return {
      row,
      status: 201,
      targetType: "mobileAppSigningKey",
      fields: ["status", "rotatedAt", "keyId"],
      apply: () => {
        mockDb.mobileAppSigningKeys = [...replaceRow(mockDb.mobileAppSigningKeys, ended), row];
      },
    };
  }),
];
