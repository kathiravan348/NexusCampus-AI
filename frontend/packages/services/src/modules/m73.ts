import {
  CatalogueAdoptionSchema,
  ComparisonSuggestionSchema,
  FranchiseAgreementSchema,
  GroupKpiValueSchema,
  InheritedSettingSchema,
  PAGE_SIZE_MAX,
  RoyaltyStatementSchema,
  SettingOverrideSchema,
  SharedCatalogueItemSchema,
  pageSchema,
  type ComparisonDecision,
  type GroupKpiCode,
  type RoyaltyStatementStatus,
  type SharedCatalogueKind,
  type SharedCatalogueStatus,
} from "@nexus/contracts";
import { queryKeys } from "../keys";
import { NO_PERSIST, useScopedQuery } from "../query";

const all = { pageSize: PAGE_SIZE_MAX };
const GroupKpiPage = pageSchema(GroupKpiValueSchema);
const ComparisonPage = pageSchema(ComparisonSuggestionSchema);
const CatalogueItemPage = pageSchema(SharedCatalogueItemSchema);
const CatalogueAdoptionPage = pageSchema(CatalogueAdoptionSchema);
const GroupSettingPage = pageSchema(InheritedSettingSchema);
const SettingOverridePage = pageSchema(SettingOverrideSchema);
const FranchiseAgreementPage = pageSchema(FranchiseAgreementSchema);
const RoyaltyStatementPage = pageSchema(RoyaltyStatementSchema);

export type GroupKpiFilters = {
  readonly code?: GroupKpiCode;
  readonly institutionId?: string;
  readonly campusId?: string;
};
export type GroupCatalogueFilters = {
  readonly kind?: SharedCatalogueKind;
  readonly status?: SharedCatalogueStatus;
};
export type RoyaltyStatementFilters = {
  readonly agreementId?: string;
  readonly status?: RoyaltyStatementStatus;
};

/** Aggregates only; a suppressed cell has no value (D216 rule 1). */
export function useGroupKpis(filters: GroupKpiFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m73.kpis(s, filters),
    (c, signal) => c.get("/group-kpis", GroupKpiPage, { ...all, ...filters }, { signal }),
  );
}

export function useComparisonSuggestions(filters: { readonly decision?: ComparisonDecision } = {}) {
  return useScopedQuery(
    (s) => queryKeys.m73.comparisonSuggestions(s, filters),
    (c, signal) =>
      c.get("/comparison-suggestions", ComparisonPage, { ...all, ...filters }, { signal }),
  );
}

export function useGroupCatalogueItems(filters: GroupCatalogueFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m73.catalogueItems(s, filters),
    (c, signal) =>
      c.get("/group-catalogue-items", CatalogueItemPage, { ...all, ...filters }, { signal }),
  );
}

export function useCatalogueAdoptions(filters: { readonly itemId?: string } = {}) {
  return useScopedQuery(
    (s) => queryKeys.m73.catalogueAdoptions(s, filters),
    (c, signal) =>
      c.get("/catalogue-adoptions", CatalogueAdoptionPage, { ...all, ...filters }, { signal }),
  );
}

export function useGroupSettings() {
  return useScopedQuery(
    (s) => queryKeys.m73.settings(s),
    (c, signal) => c.get("/group-settings", GroupSettingPage, all, { signal }),
  );
}

export function useSettingOverrides(filters: { readonly institutionId?: string } = {}) {
  return useScopedQuery(
    (s) => queryKeys.m73.settingOverrides(s, filters),
    (c, signal) =>
      c.get("/setting-overrides", SettingOverridePage, { ...all, ...filters }, { signal }),
  );
}

/** Money terms: never kept on the device. */
export function useFranchiseAgreements(filters: { readonly institutionId?: string } = {}) {
  return useScopedQuery(
    (s) => queryKeys.m73.franchiseAgreements(s, filters),
    (c, signal) =>
      c.get("/franchise-agreements", FranchiseAgreementPage, { ...all, ...filters }, { signal }),
    true,
    NO_PERSIST,
  );
}

/** Money terms: never kept on the device. */
export function useRoyaltyStatements(filters: RoyaltyStatementFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m73.royaltyStatements(s, filters),
    (c, signal) =>
      c.get("/royalty-statements", RoyaltyStatementPage, { ...all, ...filters }, { signal }),
    true,
    NO_PERSIST,
  );
}
