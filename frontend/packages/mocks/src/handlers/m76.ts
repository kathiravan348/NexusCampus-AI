import {
  ExtensionInstallSchema,
  ExtensionKindSchema,
  ExtensionReviewSchema,
  ExtensionVersionSchema,
  InstalledExtensionSchema,
  MarketplaceExtensionSchema,
  pageSchema,
} from "@nexus/contracts";
import { ApiFailure, ofTenant } from "../context";
import { mockDb } from "../db";
import { get, list, param, type RouteContext } from "./route";

/**
 * M76 marketplace read handlers (NEX-758, D216 rule 5, D242). The catalogue is shared by all tenants and offers only
 * listed extensions with an approved review; a tenant also sees what its own install rows name. Installs never leave
 * their tenant.
 */

const DECIDE = ["m76.extensions.install", "m76.extensions.approve"] as const;
const CATALOGUE = { module: "M76", permission: ["m76.marketplace.read", ...DECIDE] } as const;
const OPEN = { module: "M76", permission: "m76.marketplace.read" } as const;
const INSTALLS = { module: "M76", permission: DECIDE } as const;

function oneOf<T extends string>(url: URL, key: string, options: readonly T[]): T | null {
  const value = param(url, key);
  if (value === null) return null;
  const known = options.find((option) => option === value);
  if (known === undefined) {
    throw new ApiFailure("invalid_request", [{ path: key, message: "Unknown value" }]);
  }
  return known;
}

const ownInstalls = ({ viewer }: RouteContext) =>
  ofTenant(mockDb.extensionInstalls, viewer.tenantId);

function visibleExtensions(ctx: RouteContext) {
  const own = new Set(ownInstalls(ctx).map((row) => row.extensionId));
  return mockDb.marketplaceExtensions.filter((row) => row.status === "listed" || own.has(row.id));
}

function visibleVersions(ctx: RouteContext) {
  const extensions = new Set(visibleExtensions(ctx).map((row) => row.id));
  const own = new Set(ownInstalls(ctx).map((row) => row.versionId));
  const approved = new Set(
    mockDb.extensionReviews.filter((row) => row.status === "approved").map((row) => row.versionId),
  );
  return mockDb.extensionVersions.filter(
    (row) => extensions.has(row.extensionId) && (approved.has(row.id) || own.has(row.id)),
  );
}

/** The id named in the query, or `null` for all; one the viewer may not see is the same as none (404). */
function visibleId(ctx: RouteContext, key: string, rows: readonly { readonly id: string }[]) {
  const id = param(ctx.url, key);
  if (id !== null && !rows.some((row) => row.id === id)) throw new ApiFailure("not_found");
  return id;
}

export const m76Handlers = [
  get("/marketplace-extensions", CATALOGUE, (ctx) => {
    const kind = oneOf(ctx.url, "kind", ExtensionKindSchema.options);
    const rows = visibleExtensions(ctx).filter((row) => kind === null || row.kind === kind);
    return list(ctx, rows, pageSchema(MarketplaceExtensionSchema));
  }),
  get("/extension-versions", CATALOGUE, (ctx) => {
    const id = visibleId(ctx, "extensionId", visibleExtensions(ctx));
    const rows = visibleVersions(ctx).filter((row) => id === null || row.extensionId === id);
    return list(ctx, rows, pageSchema(ExtensionVersionSchema));
  }),
  get("/extension-reviews", INSTALLS, (ctx) => {
    const versions = visibleVersions(ctx);
    const id = visibleId(ctx, "versionId", versions);
    const ids = new Set(versions.map((row) => row.id));
    const rows = mockDb.extensionReviews.filter(
      (row) => ids.has(row.versionId) && (id === null || row.versionId === id),
    );
    return list(ctx, rows, pageSchema(ExtensionReviewSchema));
  }),
  get("/installed-extensions", OPEN, (ctx) => {
    const usable = new Set(
      mockDb.marketplaceExtensions
        .filter((row) => row.kind === "module" && row.status !== "withdrawn")
        .map((row) => row.id),
    );
    const rows = ownInstalls(ctx)
      .filter((row) => row.status === "installed" && usable.has(row.extensionId))
      .map(({ id, extensionId }) => ({ id, extensionId }));
    return list(ctx, rows, pageSchema(InstalledExtensionSchema));
  }),
  // The demo extensions have no package, here and on a server with the demo data alike, so none can run (D295).
  get("/extension-installs/:id/frame", OPEN, (ctx) => {
    const known = ownInstalls(ctx).some((row) => row.id === ctx.params["id"]);
    throw new ApiFailure(known ? "conflict" : "not_found");
  }),
  get("/extension-installs", INSTALLS, (ctx) => {
    const status = oneOf(ctx.url, "status", ExtensionInstallSchema.shape.status.options);
    const rows = ownInstalls(ctx).filter((row) => status === null || row.status === status);
    return list(ctx, rows, pageSchema(ExtensionInstallSchema));
  }),
];
