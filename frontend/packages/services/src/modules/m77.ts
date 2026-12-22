import {
  MobileAppBuildSchema,
  MobileAppProfileSchema,
  MobileAppReleaseSchema,
  MobileAppSigningKeyRefSchema,
  MobileAppStoreListingSchema,
  PAGE_SIZE_MAX,
  pageSchema,
  type MobileAppBuild,
  type MobileAppPlatform,
  type MobileAppProfile,
  type MobileAppReleaseTrack,
  type MobileAppSigningKeyRef,
} from "@nexus/contracts";
import { queryKeys } from "../keys";
import { NO_PERSIST, useScopedQuery } from "../query";

/** M77 white-label apps (NEX-760): online only, so nothing here is kept on the device. */
const all = { pageSize: PAGE_SIZE_MAX };
const ProfilePage = pageSchema(MobileAppProfileSchema);
const BuildPage = pageSchema(MobileAppBuildSchema);
const ListingPage = pageSchema(MobileAppStoreListingSchema);
const ReleasePage = pageSchema(MobileAppReleaseSchema);
const SigningKeyPage = pageSchema(MobileAppSigningKeyRefSchema);

export function useMobileAppProfiles(
  filters: { readonly status?: MobileAppProfile["status"] } = {},
) {
  return useScopedQuery(
    (s) => queryKeys.m77.profiles(s, filters),
    (c, signal) => c.get("/mobile-app-profiles", ProfilePage, { ...all, ...filters }, { signal }),
    true,
    NO_PERSIST,
  );
}

export function useMobileAppBuilds(
  filters: { readonly profileId?: string; readonly status?: MobileAppBuild["status"] } = {},
) {
  return useScopedQuery(
    (s) => queryKeys.m77.builds(s, filters),
    (c, signal) => c.get("/mobile-app-builds", BuildPage, { ...all, ...filters }, { signal }),
    true,
    NO_PERSIST,
  );
}

export function useMobileAppListings(
  filters: { readonly profileId?: string; readonly platform?: MobileAppPlatform } = {},
) {
  return useScopedQuery(
    (s) => queryKeys.m77.listings(s, filters),
    (c, signal) => c.get("/mobile-app-listings", ListingPage, { ...all, ...filters }, { signal }),
    true,
    NO_PERSIST,
  );
}

export function useMobileAppReleases(
  filters: { readonly profileId?: string; readonly track?: MobileAppReleaseTrack } = {},
) {
  return useScopedQuery(
    (s) => queryKeys.m77.releases(s, filters),
    (c, signal) => c.get("/mobile-app-releases", ReleasePage, { ...all, ...filters }, { signal }),
    true,
    NO_PERSIST,
  );
}

export function useMobileAppSigningKeys(
  filters: { readonly profileId?: string; readonly status?: MobileAppSigningKeyRef["status"] } = {},
) {
  return useScopedQuery(
    (s) => queryKeys.m77.signingKeys(s, filters),
    (c, signal) =>
      c.get("/mobile-app-signing-keys", SigningKeyPage, { ...all, ...filters }, { signal }),
    true,
    NO_PERSIST,
  );
}
