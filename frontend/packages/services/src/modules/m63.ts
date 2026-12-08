import {
  PAGE_SIZE_MAX,
  ServiceCatalogueItemSchema,
  ServiceDeskAiSuggestionSchema,
  ServiceRequestEventSchema,
  ServiceRequestSchema,
  pageSchema,
  type ServiceAiDecisionInput,
  type ServiceAssignInput,
  type ServiceCommentInput,
  type ServiceDeskAiSuggestion,
  type ServiceRequest,
  type ServiceRequestEvent,
  type ServiceRequestInput,
  type ServiceStatusInput,
} from "@nexus/contracts";
import {
  useMutation,
  useQueryClient,
  type QueryClient,
  type QueryKey,
} from "@tanstack/react-query";
import { ApiRequestError, type ApiClient, type Parser } from "../client";
import { queryKeys, type KeyScope } from "../keys";
import { idempotencyHeaders, useOutboxMutation, type OutboxMutationResult } from "../mutation";
import { useScopedQuery, useServices } from "../query";

const all = { pageSize: PAGE_SIZE_MAX };
const ServiceCatalogueItemPage = pageSchema(ServiceCatalogueItemSchema);
const ServiceRequestPage = pageSchema(ServiceRequestSchema);
const ServiceRequestEventPage = pageSchema(ServiceRequestEventSchema);
const ServiceDeskAiSuggestionPage = pageSchema(ServiceDeskAiSuggestionSchema);

export function useServiceCatalogueItems() {
  return useScopedQuery(
    (s) => queryKeys.m63.serviceCatalogueItems(s),
    (c, signal) => c.get("/service-catalogue-items", ServiceCatalogueItemPage, all, { signal }),
  );
}

export function useServiceRequests() {
  return useScopedQuery(
    (s) => queryKeys.m63.serviceRequests(s),
    (c, signal) => c.get("/service-requests", ServiceRequestPage, all, { signal }),
  );
}

export function useServiceRequest(serviceRequestId: string | null) {
  const path = `/service-requests/${encodeURIComponent(serviceRequestId ?? "")}`;
  return useScopedQuery(
    (s) => queryKeys.m63.serviceRequest(s, serviceRequestId),
    (c, signal) => c.get(path, ServiceRequestSchema, undefined, { signal }),
    serviceRequestId !== null,
  );
}

export function useServiceRequestEvents(serviceRequestId: string | null = null) {
  const query = serviceRequestId === null ? all : { ...all, serviceRequestId };
  return useScopedQuery(
    (s) => queryKeys.m63.serviceRequestEvents(s, serviceRequestId),
    (c, signal) => c.get("/service-request-events", ServiceRequestEventPage, query, { signal }),
  );
}

export function useServiceDeskAiSuggestions(serviceRequestId: string | null = null) {
  const query = serviceRequestId === null ? all : { ...all, serviceRequestId };
  return useScopedQuery(
    (s) => queryKeys.m63.serviceDeskAiSuggestions(s, serviceRequestId),
    (c, signal) =>
      c.get("/service-desk-ai-suggestions", ServiceDeskAiSuggestionPage, query, { signal }),
  );
}

const enc = encodeURIComponent;

const serviceDeskWritePrefixes = (s: KeyScope): readonly QueryKey[] => [
  queryKeys.m63.serviceRequests(s).slice(0, -1),
  queryKeys.m63.serviceRequestEvents(s, null).slice(0, -1),
  queryKeys.m63.serviceDeskAiSuggestions(s, null).slice(0, -1),
];

function invalidateM63(qc: QueryClient, scope: KeyScope): Promise<void[]> {
  return Promise.all(
    serviceDeskWritePrefixes(scope).map((queryKey) => qc.invalidateQueries({ queryKey })),
  );
}

function isOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

/** M63 online-only writes (L1): fail offline without queuing, fresh `Idempotency-Key` per call. */
function useM63OnlineWrite<Input, Result>(
  path: (input: Input) => string,
  body: (input: Input) => unknown,
  schema: Parser<Result>,
) {
  const { client, scope } = useServices();
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async (input: Input) => {
      if (!scope) throw new Error("Sign in before writing");
      if (isOffline()) throw new Error("Connect to save");
      try {
        const result = await client.send("POST", path(input), body(input), schema, {
          headers: idempotencyHeaders(globalThis.crypto.randomUUID()),
        });
        await invalidateM63(qc, scope);
        return result;
      } catch (error) {
        if (error instanceof ApiRequestError && error.offline) {
          throw new Error("Connect to save");
        }
        throw error;
      }
    },
  });
}

/**
 * Raises a request or complaint via the L2 outbox (queued offline), or a grievance online only
 * so grievance text never enters IndexedDB / the outbox (D140 rule 3, V-2).
 */
export function useRaiseServiceRequest() {
  const { client, scope } = useServices();
  const qc = useQueryClient();
  const send = async (
    api: ApiClient,
    input: ServiceRequestInput,
    idempotencyKey: string,
  ): Promise<ServiceRequest> => {
    const created = await api.send("POST", "/service-requests", input, ServiceRequestSchema, {
      headers: idempotencyHeaders(idempotencyKey),
    });
    if (scope) await invalidateM63(qc, scope);
    return created;
  };

  const outbox = useOutboxMutation<ServiceRequestInput, ServiceRequest>({
    moduleId: "M63",
    operation: "serviceRequest.raise",
    mergeRule: "lww-audited",
    send: (api, input, idempotencyKey) => {
      if (input.kind === "grievance") {
        return Promise.reject(new Error("Connect to save"));
      }
      return send(api, input, idempotencyKey);
    },
  });

  return useMutation<OutboxMutationResult<ServiceRequest>, Error, ServiceRequestInput>({
    networkMode: "always",
    retry: false,
    mutationFn: async (input) => {
      if (input.kind !== "grievance") return outbox.mutateAsync(input);
      if (!scope) throw new Error("Sign in before writing");
      if (isOffline()) throw new Error("Connect to save");
      try {
        const data = await send(client, input, globalThis.crypto.randomUUID());
        return { queued: false, data } as const;
      } catch (error) {
        if (error instanceof ApiRequestError && error.offline) {
          throw new Error("Connect to save");
        }
        throw error;
      }
    },
  });
}

export function useCommentServiceRequest() {
  return useM63OnlineWrite<
    { serviceRequestId: string; input: ServiceCommentInput },
    ServiceRequestEvent
  >(
    ({ serviceRequestId }) => `/service-requests/${enc(serviceRequestId)}/comments`,
    ({ input }) => input,
    ServiceRequestEventSchema,
  );
}

export function useAssignServiceRequest() {
  return useM63OnlineWrite<{ serviceRequestId: string; input: ServiceAssignInput }, ServiceRequest>(
    ({ serviceRequestId }) => `/service-requests/${enc(serviceRequestId)}/assign`,
    ({ input }) => input,
    ServiceRequestSchema,
  );
}

export function useSetServiceRequestStatus() {
  return useM63OnlineWrite<{ serviceRequestId: string; input: ServiceStatusInput }, ServiceRequest>(
    ({ serviceRequestId }) => `/service-requests/${enc(serviceRequestId)}/status`,
    ({ input }) => input,
    ServiceRequestSchema,
  );
}

export function useDecideServiceAiSuggestion() {
  return useM63OnlineWrite<
    { suggestionId: string; input: ServiceAiDecisionInput },
    ServiceDeskAiSuggestion
  >(
    ({ suggestionId }) => `/service-desk-ai-suggestions/${enc(suggestionId)}/decision`,
    ({ input }) => input,
    ServiceDeskAiSuggestionSchema,
  );
}
