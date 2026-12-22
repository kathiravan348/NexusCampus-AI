import {
  ExtensionInstallSchema,
  ExtensionReviewSchema,
  ExtensionVersionSchema,
  MarketplaceExtensionSchema,
  PAGE_SIZE_MAX,
  pageSchema,
  type ExtensionInstall,
  type ExtensionKind,
} from "@nexus/contracts";
import { queryKeys } from "../keys";
import { NO_PERSIST, useScopedQuery } from "../query";

/** M76 marketplace (NEX-758): online only, so nothing here is kept on the device. */
const all = { pageSize: PAGE_SIZE_MAX };
const ExtensionPage = pageSchema(MarketplaceExtensionSchema);
const VersionPage = pageSchema(ExtensionVersionSchema);
const ReviewPage = pageSchema(ExtensionReviewSchema);
const InstallPage = pageSchema(ExtensionInstallSchema);

export function useMarketplaceExtensions(filters: { readonly kind?: ExtensionKind } = {}) {
  return useScopedQuery(
    (s) => queryKeys.m76.extensions(s, filters),
    (c, signal) =>
      c.get("/marketplace-extensions", ExtensionPage, { ...all, ...filters }, { signal }),
    true,
    NO_PERSIST,
  );
}

export function useExtensionVersions(filters: { readonly extensionId?: string } = {}) {
  return useScopedQuery(
    (s) => queryKeys.m76.versions(s, filters),
    (c, signal) => c.get("/extension-versions", VersionPage, { ...all, ...filters }, { signal }),
    true,
    NO_PERSIST,
  );
}

export function useExtensionReviews(filters: { readonly versionId?: string } = {}) {
  return useScopedQuery(
    (s) => queryKeys.m76.reviews(s, filters),
    (c, signal) => c.get("/extension-reviews", ReviewPage, { ...all, ...filters }, { signal }),
    true,
    NO_PERSIST,
  );
}

export function useExtensionInstalls(
  filters: { readonly status?: ExtensionInstall["status"] } = {},
) {
  return useScopedQuery(
    (s) => queryKeys.m76.installs(s, filters),
    (c, signal) => c.get("/extension-installs", InstallPage, { ...all, ...filters }, { signal }),
    true,
    NO_PERSIST,
  );
}
