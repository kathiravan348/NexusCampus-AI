import {
  PAGE_SIZE_MAX,
  ServiceCatalogueItemSchema,
  ServiceDeskAiSuggestionSchema,
  ServiceRequestEventSchema,
  ServiceRequestSchema,
  pageSchema,
} from "@nexus/contracts";
import { queryKeys } from "../keys";
import { useScopedQuery } from "../query";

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
