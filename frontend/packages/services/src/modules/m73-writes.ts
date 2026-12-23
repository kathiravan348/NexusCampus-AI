import {
  CatalogueAdoptionSchema,
  ComparisonSuggestionSchema,
  InheritedSettingSchema,
  RoyaltyStatementSchema,
  SettingOverrideSchema,
  SharedCatalogueItemSchema,
  type CatalogueAdoptionInput,
  type CatalogueStatusInput,
  type ComparisonDecisionInput,
  type GroupSettingInput,
  type RoyaltyCorrectionInput,
  type SettingOverrideInput,
} from "@nexus/contracts";
import { queryKeys, type KeyScope } from "../keys";
import { useOnlineWrite } from "./online-write";

/** M73 group console writes (NEX-763, NEX-773, NEX-774; D259–D261): online only. Each list is refreshed for every filter. */
const comparisons = (s: KeyScope) => queryKeys.m73.comparisonSuggestions(s, null).slice(0, -1);
const items = (s: KeyScope) => queryKeys.m73.catalogueItems(s, null).slice(0, -1);
const adoptions = (s: KeyScope) => queryKeys.m73.catalogueAdoptions(s, null).slice(0, -1);
const settings = (s: KeyScope) => queryKeys.m73.settings(s);
const overrides = (s: KeyScope) => queryKeys.m73.settingOverrides(s, null).slice(0, -1);
const statements = (s: KeyScope) => queryKeys.m73.royaltyStatements(s, null).slice(0, -1);

export function useDecideComparison() {
  return useOnlineWrite(
    "POST",
    ({ id, input }: { readonly id: string; readonly input: ComparisonDecisionInput }) => ({
      path: `/comparison-suggestions/${encodeURIComponent(id)}/decision`,
      body: input,
    }),
    ComparisonSuggestionSchema,
    [comparisons],
  );
}

export function useSetCatalogueItemStatus() {
  return useOnlineWrite(
    "POST",
    ({ id, input }: { readonly id: string; readonly input: CatalogueStatusInput }) => ({
      path: `/group-catalogue-items/${encodeURIComponent(id)}/status`,
      body: input,
    }),
    SharedCatalogueItemSchema,
    [items],
  );
}

export function useAdoptCatalogueItem() {
  return useOnlineWrite(
    "POST",
    (input: CatalogueAdoptionInput) => ({ path: "/catalogue-adoptions", body: input }),
    CatalogueAdoptionSchema,
    [adoptions],
  );
}

export function useChangeGroupSetting() {
  return useOnlineWrite(
    "PATCH",
    ({ id, input }: { readonly id: string; readonly input: GroupSettingInput }) => ({
      path: `/group-settings/${encodeURIComponent(id)}`,
      body: input,
    }),
    InheritedSettingSchema,
    [settings],
  );
}

export function useSetSettingOverride() {
  return useOnlineWrite(
    "POST",
    ({ id, input }: { readonly id: string; readonly input: SettingOverrideInput }) => ({
      path: `/group-settings/${encodeURIComponent(id)}/overrides`,
      body: input,
    }),
    SettingOverrideSchema,
    [overrides],
  );
}

export function useRemoveSettingOverride() {
  return useOnlineWrite(
    "DELETE",
    (id: string) => ({ path: `/setting-overrides/${encodeURIComponent(id)}` }),
    SettingOverrideSchema,
    [overrides],
  );
}

export function useIssueRoyaltyStatement() {
  return useOnlineWrite(
    "POST",
    (id: string) => ({ path: `/royalty-statements/${encodeURIComponent(id)}/issue` }),
    RoyaltyStatementSchema,
    [statements],
  );
}

export function useCorrectRoyaltyStatement() {
  return useOnlineWrite(
    "POST",
    ({ id, input }: { readonly id: string; readonly input: RoyaltyCorrectionInput }) => ({
      path: `/royalty-statements/${encodeURIComponent(id)}/corrections`,
      body: input,
    }),
    RoyaltyStatementSchema,
    [statements],
  );
}
