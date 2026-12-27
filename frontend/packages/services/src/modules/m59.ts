import {
  FacilityBookingSchema,
  MaintenanceAiTriageSchema,
  MaintenancePlanSchema,
  MaintenanceTicketSchema,
  PAGE_SIZE_MAX,
  pageSchema,
  type FacilityBookingDecisionInput,
  type FacilityBookingInput,
  type MaintenanceTicket,
  type MaintenanceTicketInput,
  type MaintenanceTicketStatusInput,
  type MaintenanceTriageDecisionInput,
} from "@nexus/contracts";
import { useMutation, useQueryClient, type QueryKey } from "@tanstack/react-query";
import type { z } from "zod";
import { queryKeys, type KeyScope } from "../keys";
import { idempotencyHeaders, useOutboxMutation } from "../mutation";
import type { PageAsked } from "../pages";
import { useScopedQuery, useServices } from "../query";

const all = { pageSize: PAGE_SIZE_MAX };
const FacilityBookingPage = pageSchema(FacilityBookingSchema);
const MaintenanceTicketPage = pageSchema(MaintenanceTicketSchema);
const MaintenancePlanPage = pageSchema(MaintenancePlanSchema);
const MaintenanceAiTriagePage = pageSchema(MaintenanceAiTriageSchema);

export function useFacilityBookings(page?: PageAsked) {
  return useScopedQuery(
    (s) => queryKeys.m59.facilityBookings(s, page),
    (c, signal) =>
      c.get("/facility-bookings", FacilityBookingPage, { ...(page ?? all) }, { signal }),
    true,
    undefined,
    { keepPrevious: page !== undefined },
  );
}

export function useMaintenanceTickets(page?: PageAsked) {
  return useScopedQuery(
    (s) => queryKeys.m59.maintenanceTickets(s, page),
    (c, signal) =>
      c.get("/maintenance-tickets", MaintenanceTicketPage, { ...(page ?? all) }, { signal }),
    true,
    undefined,
    { keepPrevious: page !== undefined },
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

function ticketKeys(scope: KeyScope, id: string) {
  return [queryKeys.m59.maintenanceTickets(scope), queryKeys.m59.maintenanceTicket(scope, id)];
}

export function useRaiseMaintenanceTicket() {
  const { scope } = useServices();
  const qc = useQueryClient();
  return useOutboxMutation<MaintenanceTicketInput, MaintenanceTicket>({
    moduleId: "M59",
    operation: "maintenance.ticket",
    mergeRule: "lww-audited",
    send: async (client, input, key) => {
      const ticket = await client.send(
        "POST",
        "/maintenance-tickets",
        input,
        MaintenanceTicketSchema,
        {
          headers: idempotencyHeaders(key),
        },
      );
      if (scope)
        await Promise.all(
          ticketKeys(scope, ticket.id).map((queryKey) => qc.invalidateQueries({ queryKey })),
        );
      return ticket;
    },
  });
}

function useOnlineFacilityWrite<Vars, Input, Output>(
  target: (vars: Vars) => { path: string; input: Input },
  schema: z.ZodType<Output>,
  keys: (scope: KeyScope, data: Output) => QueryKey[],
) {
  const { client, scope } = useServices();
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async (vars: Vars) => {
      if (!scope) throw new Error("Sign in before writing");
      if (typeof navigator !== "undefined" && navigator.onLine === false)
        throw new Error("Connect to save");
      const { path, input } = target(vars);
      const data = await client.send("POST", path, input, schema, {
        headers: idempotencyHeaders(crypto.randomUUID()),
      });
      await Promise.all(keys(scope, data).map((queryKey) => qc.invalidateQueries({ queryKey })));
      return data;
    },
  });
}

const bookingKeys = (scope: KeyScope) => [queryKeys.m59.facilityBookings(scope)];

export function useRequestBooking() {
  return useOnlineFacilityWrite(
    (input: FacilityBookingInput) => ({ path: "/facility-bookings", input }),
    FacilityBookingSchema,
    bookingKeys,
  );
}

export function useDecideBooking() {
  return useOnlineFacilityWrite(
    ({ bookingId, input }: { bookingId: string; input: FacilityBookingDecisionInput }) => ({
      path: `/facility-bookings/${encodeURIComponent(bookingId)}/decision`,
      input,
    }),
    FacilityBookingSchema,
    bookingKeys,
  );
}

export function useCancelBooking() {
  return useOnlineFacilityWrite(
    ({ bookingId }: { bookingId: string }) => ({
      path: `/facility-bookings/${encodeURIComponent(bookingId)}/cancel`,
      input: {},
    }),
    FacilityBookingSchema,
    bookingKeys,
  );
}

export function useSetTicketStatus() {
  return useOnlineFacilityWrite(
    ({ ticketId, input }: { ticketId: string; input: MaintenanceTicketStatusInput }) => ({
      path: `/maintenance-tickets/${encodeURIComponent(ticketId)}/status`,
      input,
    }),
    MaintenanceTicketSchema,
    (scope, ticket) => ticketKeys(scope, ticket.id),
  );
}

export function useDecideTicketTriage() {
  return useOnlineFacilityWrite(
    ({ triageId, input }: { triageId: string; input: MaintenanceTriageDecisionInput }) => ({
      path: `/maintenance-ai-triages/${encodeURIComponent(triageId)}/decision`,
      input,
    }),
    MaintenanceAiTriageSchema,
    (scope, triage) => [
      ...ticketKeys(scope, triage.ticketId),
      queryKeys.m59.maintenanceAiTriages(scope, triage.ticketId),
      queryKeys.m59.maintenanceAiTriages(scope, null),
    ],
  );
}
