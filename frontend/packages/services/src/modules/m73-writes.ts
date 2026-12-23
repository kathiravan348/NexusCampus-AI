import {
  CatalogueAdoptionSchema,
  ComparisonSuggestionSchema,
  SharedCatalogueItemSchema,
  type CatalogueAdoptionInput,
  type CatalogueStatusInput,
  type ComparisonDecisionInput,
} from "@nexus/contracts";
import { queryKeys, type KeyScope } from "../keys";
import { useOnlineWrite } from "./online-write";

/** M73 group console writes (NEX-763, D259): online only. Each list is refreshed for every filter. */
const comparisons = (s: KeyScope) => queryKeys.m73.comparisonSuggestions(s, null).slice(0, -1);
const items = (s: KeyScope) => queryKeys.m73.catalogueItems(s, null).slice(0, -1);
const adoptions = (s: KeyScope) => queryKeys.m73.catalogueAdoptions(s, null).slice(0, -1);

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
