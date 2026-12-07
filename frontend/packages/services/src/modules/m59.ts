import {
  FacilityBookingSchema,
  MaintenanceAiTriageSchema,
  MaintenancePlanSchema,
  MaintenanceTicketSchema,
  PAGE_SIZE_MAX,
  pageSchema,
} from "@nexus/contracts";
import { queryKeys } from "../keys";
import { useScopedQuery } from "../query";

const all = { pageSize: PAGE_SIZE_MAX };
const FacilityBookingPage = pageSchema(FacilityBookingSchema);
const MaintenanceTicketPage = pageSchema(MaintenanceTicketSchema);
const MaintenancePlanPage = pageSchema(MaintenancePlanSchema);
const MaintenanceAiTriagePage = pageSchema(MaintenanceAiTriageSchema);

export function useFacilityBookings() {
  return useScopedQuery(
    (s) => queryKeys.m59.facilityBookings(s),
    (c, signal) => c.get("/facility-bookings", FacilityBookingPage, all, { signal }),
  );
}

export function useMaintenanceTickets() {
  return useScopedQuery(
    (s) => queryKeys.m59.maintenanceTickets(s),
    (c, signal) => c.get("/maintenance-tickets", MaintenanceTicketPage, all, { signal }),
  );
}

export function useMaintenanceTicket(ticketId: string | null) {
  const path = `/maintenance-tickets/${encodeURIComponent(ticketId ?? "")}`;
  return useScopedQuery(
    (s) => queryKeys.m59.maintenanceTicket(s, ticketId),
    (c, signal) => c.get(path, MaintenanceTicketSchema, undefined, { signal }),
    ticketId !== null,
  );
}

export function useMaintenancePlans() {
  return useScopedQuery(
    (s) => queryKeys.m59.maintenancePlans(s),
    (c, signal) => c.get("/maintenance-plans", MaintenancePlanPage, all, { signal }),
  );
}

export function useMaintenanceAiTriages(ticketId: string | null = null) {
  const query = ticketId === null ? all : { ...all, ticketId };
  return useScopedQuery(
    (s) => queryKeys.m59.maintenanceAiTriages(s, ticketId),
    (c, signal) => c.get("/maintenance-ai-triages", MaintenanceAiTriagePage, query, { signal }),
  );
}
