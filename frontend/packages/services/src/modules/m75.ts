import {
  ApiClientSchema,
  IntegrationConnectionSchema,
  MappingSetSchema,
  MappingSuggestionSchema,
  PAGE_SIZE_MAX,
  SyncJobSchema,
  WebhookDeliverySchema,
  WebhookSubscriptionSchema,
  pageSchema,
  type ApiClient,
  type IntegrationKind,
  type MappingDecision,
  type SyncJob,
  type WebhookDelivery,
  type WebhookSubscription,
} from "@nexus/contracts";
import { queryKeys } from "../keys";
import { NO_PERSIST, useScopedQuery } from "../query";

/** M75 integrations hub (NEX-671): online only, so nothing here is kept on the device. */
const all = { pageSize: PAGE_SIZE_MAX };
const ConnectionPage = pageSchema(IntegrationConnectionSchema);
const SyncJobPage = pageSchema(SyncJobSchema);
const MappingSetPage = pageSchema(MappingSetSchema);
const SuggestionPage = pageSchema(MappingSuggestionSchema);
const ApiClientPage = pageSchema(ApiClientSchema);
const WebhookPage = pageSchema(WebhookSubscriptionSchema);
const DeliveryPage = pageSchema(WebhookDeliverySchema);

export function useIntegrationConnections(filters: { readonly kind?: IntegrationKind } = {}) {
  return useScopedQuery(
    (s) => queryKeys.m75.connections(s, filters),
    (c, signal) =>
      c.get("/integration-connections", ConnectionPage, { ...all, ...filters }, { signal }),
    true,
    NO_PERSIST,
  );
}

export function useSyncJobs(
  filters: { readonly connectionId?: string; readonly status?: SyncJob["status"] } = {},
) {
  return useScopedQuery(
    (s) => queryKeys.m75.syncJobs(s, filters),
    (c, signal) => c.get("/integration-sync-jobs", SyncJobPage, { ...all, ...filters }, { signal }),
    true,
    NO_PERSIST,
  );
}

export function useMappingSets(filters: { readonly connectionId?: string } = {}) {
  return useScopedQuery(
    (s) => queryKeys.m75.mappingSets(s, filters),
    (c, signal) =>
      c.get("/integration-mapping-sets", MappingSetPage, { ...all, ...filters }, { signal }),
    true,
    NO_PERSIST,
  );
}

export function useMappingSuggestions(
  filters: { readonly connectionId?: string; readonly decision?: MappingDecision } = {},
) {
  return useScopedQuery(
    (s) => queryKeys.m75.mappingSuggestions(s, filters),
    (c, signal) =>
      c.get("/integration-mapping-suggestions", SuggestionPage, { ...all, ...filters }, { signal }),
    true,
    NO_PERSIST,
  );
}

export function useApiClients(filters: { readonly status?: ApiClient["status"] } = {}) {
  return useScopedQuery(
    (s) => queryKeys.m75.apiClients(s, filters),
    (c, signal) => c.get("/api-clients", ApiClientPage, { ...all, ...filters }, { signal }),
    true,
    NO_PERSIST,
  );
}

export function useWebhookSubscriptions(
  filters: { readonly status?: WebhookSubscription["status"] } = {},
) {
  return useScopedQuery(
    (s) => queryKeys.m75.webhooks(s, filters),
    (c, signal) => c.get("/webhook-subscriptions", WebhookPage, { ...all, ...filters }, { signal }),
    true,
    NO_PERSIST,
  );
}

export function useWebhookDeliveries(
  filters: { readonly subscriptionId?: string; readonly status?: WebhookDelivery["status"] } = {},
) {
  return useScopedQuery(
    (s) => queryKeys.m75.webhookDeliveries(s, filters),
    (c, signal) => c.get("/webhook-deliveries", DeliveryPage, { ...all, ...filters }, { signal }),
    true,
    NO_PERSIST,
  );
}
