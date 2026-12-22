import {
  CatalogueAdoptionSchema,
  ComparisonDecisionSchema,
  ComparisonSuggestionSchema,
  FranchiseAgreementSchema,
  GroupKpiCodeSchema,
  GroupKpiValueSchema,
  InheritedSettingSchema,
  RoyaltyStatementSchema,
  RoyaltyStatementStatusSchema,
  SettingOverrideSchema,
  SharedCatalogueItemSchema,
  SharedCatalogueKindSchema,
  SharedCatalogueStatusSchema,
  pageSchema,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, type Viewer } from "../context";
import { mockDb } from "../db";
import { get, list, param } from "./route";

/**
 * M73 group console read handlers (NEX-670, D216 rules 1 and 2, D238). KPIs are aggregates with small cells already
 * suppressed. Franchise terms and royalties need `m73.franchise.manage`; `m73.group.read` alone never shows them.
 */

const GROUP = { module: "M73", permission: "m73.group.read" } as const;
const CATALOGUE = {
  module: "M73",
  permission: ["m73.group.read", "m73.catalogue.manage"],
} as const;
const SETTINGS = {
  module: "M73",
  permission: ["m73.group.read", "m73.settings.manage"],
} as const;
const FRANCHISE = { module: "M73", permission: "m73.franchise.manage" } as const;

/** A filter id that must be one of the rows the viewer may see: any other id → 404. */
function ownId(rows: readonly { readonly id: string }[], url: URL, key: string): string | null {
  const id = param(url, key);
  if (id !== null && !rows.some((row) => row.id === id)) throw new ApiFailure("not_found");
  return id;
}

const institutionFilter = (viewer: Viewer, url: URL) =>
  ownId(ofTenant(mockDb.institutions, viewer.tenantId), url, "institutionId");

function oneOf<T extends string>(
  url: URL,
  key: string,
  schema: { readonly options: readonly T[] },
): T | null {
  const value = param(url, key);
  if (value === null) return null;
  const known = schema.options.find((option) => option === value);
  if (known === undefined) {
    throw new ApiFailure("invalid_request", [{ path: key, message: "Unknown value" }]);
  }
  return known;
}

/** Drafts are visible only to people who manage the catalogue. */
function visibleItems(viewer: Viewer) {
  const manage = viewer.permissions.has("m73.catalogue.manage");
  return ofTenant(mockDb.groupCatalogueItems, viewer.tenantId).filter(
    (row) => manage || row.status !== "draft",
  );
}

export const m73Handlers = [
  get("/group-kpis", GROUP, (ctx) => {
    const code = oneOf(ctx.url, "code", GroupKpiCodeSchema);
    const institutionId = institutionFilter(ctx.viewer, ctx.url);
    const campusId = ownId(ofTenant(mockDb.campuses, ctx.viewer.tenantId), ctx.url, "campusId");
    const rows = ofTenant(mockDb.groupKpiValues, ctx.viewer.tenantId).filter(
      (row) =>
        (code === null || row.code === code) &&
        (institutionId === null || row.institutionId === institutionId) &&
        (campusId === null || row.campusId === campusId),
    );
    return list(ctx, rows, pageSchema(GroupKpiValueSchema));
  }),
  get("/comparison-suggestions", GROUP, (ctx) => {
    const decision = oneOf(ctx.url, "decision", ComparisonDecisionSchema);
    const rows = ofTenant(mockDb.comparisonSuggestions, ctx.viewer.tenantId).filter(
      (row) => decision === null || row.decision === decision,
    );
    return list(ctx, rows, pageSchema(ComparisonSuggestionSchema));
  }),
  get("/group-catalogue-items", CATALOGUE, (ctx) => {
    const kind = oneOf(ctx.url, "kind", SharedCatalogueKindSchema);
    const status = oneOf(ctx.url, "status", SharedCatalogueStatusSchema);
    const rows = visibleItems(ctx.viewer).filter(
      (row) => (kind === null || row.kind === kind) && (status === null || row.status === status),
    );
    return list(ctx, rows, pageSchema(SharedCatalogueItemSchema));
  }),
  get("/catalogue-adoptions", CATALOGUE, (ctx) => {
    const items = visibleItems(ctx.viewer);
    const itemId = ownId(items, ctx.url, "itemId");
    const visible = new Set(items.map((row) => row.id));
    const rows = ofTenant(mockDb.catalogueAdoptions, ctx.viewer.tenantId).filter(
      (row) => visible.has(row.itemId) && (itemId === null || row.itemId === itemId),
    );
    return list(ctx, rows, pageSchema(CatalogueAdoptionSchema));
  }),
  get("/group-settings", SETTINGS, (ctx) =>
    list(
      ctx,
      ofTenant(mockDb.groupSettings, ctx.viewer.tenantId),
      pageSchema(InheritedSettingSchema),
    ),
  ),
  get("/setting-overrides", SETTINGS, (ctx) => {
    const institutionId = institutionFilter(ctx.viewer, ctx.url);
    const rows = ofTenant(mockDb.settingOverrides, ctx.viewer.tenantId).filter(
      (row) => institutionId === null || row.institutionId === institutionId,
    );
    return list(ctx, rows, pageSchema(SettingOverrideSchema));
  }),
  get("/franchise-agreements", FRANCHISE, (ctx) => {
    const institutionId = institutionFilter(ctx.viewer, ctx.url);
    const rows = ofTenant(mockDb.franchiseAgreements, ctx.viewer.tenantId).filter(
      (row) => institutionId === null || row.institutionId === institutionId,
    );
    return list(ctx, rows, pageSchema(FranchiseAgreementSchema));
  }),
  get("/royalty-statements", FRANCHISE, (ctx) => {
    const agreements = ofTenant(mockDb.franchiseAgreements, ctx.viewer.tenantId);
    const agreementId = ownId(agreements, ctx.url, "agreementId");
    const status = oneOf(ctx.url, "status", RoyaltyStatementStatusSchema);
    const rows = ofTenant(mockDb.royaltyStatements, ctx.viewer.tenantId).filter(
      (row) =>
        (agreementId === null || row.agreementId === agreementId) &&
        (status === null || row.status === status),
    );
    return list(ctx, rows, pageSchema(RoyaltyStatementSchema));
  }),
];
