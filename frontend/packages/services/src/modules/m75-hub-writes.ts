import {
  IntegrationConnectionSchema,
  MappingSuggestionSchema,
  type IntegrationConnectionInput,
  type MappingDecisionInput,
} from "@nexus/contracts";
import { queryKeys, type KeyScope } from "../keys";
import { useOnlineWrite } from "./online-write";

/** M75 services and decisions on suggested matches (NEX-781, D271): online only. */
const connections = (s: KeyScope) => queryKeys.m75.connections(s, null).slice(0, -1);
const jobs = (s: KeyScope) => queryKeys.m75.syncJobs(s, null).slice(0, -1);
const mappings = (s: KeyScope) => queryKeys.m75.mappingSets(s, null).slice(0, -1);
const suggestions = (s: KeyScope) => queryKeys.m75.mappingSuggestions(s, null).slice(0, -1);
const PATH = "/integration-connections";

export const useAddConnection = () =>
  useOnlineWrite(
    "POST",
    (body: IntegrationConnectionInput) => ({ path: PATH, body }),
    IntegrationConnectionSchema,
    [connections],
  );

/** Also stops its waiting and running syncs. */
export const useDisconnectConnection = () =>
  useOnlineWrite(
    "POST",
    (id: string) => ({ path: `${PATH}/${encodeURIComponent(id)}/disconnect` }),
    IntegrationConnectionSchema,
    [connections, jobs],
  );

export const useRemoveConnection = () =>
  useOnlineWrite(
    "DELETE",
    (id: string) => ({ path: `${PATH}/${encodeURIComponent(id)}` }),
    IntegrationConnectionSchema,
    [connections, jobs, mappings, suggestions],
  );

/** Records a person's decision; no matched field changes. */
export const useDecideMappingSuggestion = () =>
  useOnlineWrite(
    "POST",
    ({ id, input }: { readonly id: string; readonly input: MappingDecisionInput }) => ({
      path: `/integration-mapping-suggestions/${encodeURIComponent(id)}/decision`,
      body: input,
    }),
    MappingSuggestionSchema,
    [suggestions],
  );
