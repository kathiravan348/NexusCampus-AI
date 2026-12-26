import {
  HiredDriverContactsSchema,
  TripDriverSheetSchema,
  TripTravelViewSchema,
  type DrivingRuleInput,
  type HiredBusInput,
  type TripBusTravelPlanInput,
  type TripTravelView,
} from "@nexus/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "../keys";
import { idempotencyHeaders } from "../mutation";
import { NO_PERSIST, useScopedQuery, useServices } from "../query";

const travelPath = (tripId: string) => `/trips/${encodeURIComponent(tripId)}/travel`;

/** Long-journey travel view (stops, drivers, driving rule, hired-bus paper status; zero plain driver PII). */
export function useTripTravel(tripId: string, enabled = true) {
  return useScopedQuery(
    (s) => queryKeys.m66.tripTravel(s, tripId),
    (c, signal) => c.get(travelPath(tripId), TripTravelViewSchema, {}, { signal }),
    enabled,
  );
}

/** Audited, online-only read of sealed hired driver name and phone (`no-store`, `NO_PERSIST`, `gcTime: 0`). */
export function useHiredDriverContacts(tripId: string, enabled: boolean) {
  const { client, scope } = useServices();
  return useQuery({
    queryKey: scope ? queryKeys.m66.tripHiredContacts(scope, tripId) : ["signed-out"],
    queryFn: ({ signal }) =>
      client.get(`${travelPath(tripId)}/hired-contacts`, HiredDriverContactsSchema, {}, { signal }),
    enabled: scope !== null && enabled,
    meta: NO_PERSIST,
    gcTime: 0,
    staleTime: Infinity,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

/** Driver sheet containing ONLY stops, times and the school's phone number (no learner/staff/family data). */
export function useTripDriverSheet(tripId: string, busId: string | null) {
  return useScopedQuery(
    (s) => queryKeys.m66.tripDriverSheet(s, tripId, busId ?? ""),
    (c, signal) =>
      c.get(
        `/trips/${encodeURIComponent(tripId)}/buses/${encodeURIComponent(busId!)}/driver-sheet`,
        TripDriverSheetSchema,
        {},
        { signal },
      ),
    busId !== null,
  );
}

function useOnlineTravelWrite<T>(
  tripId: string,
  path: (vars: T) => string,
  bodyOf: (vars: T) => unknown,
) {
  const { client, scope } = useServices();
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async (vars: T): Promise<TripTravelView> => {
      if (!scope) throw new Error("Sign in before writing");
      if (typeof navigator !== "undefined" && !navigator.onLine) throw new Error("Connect to save");
      const view = await client.send("POST", path(vars), bodyOf(vars), TripTravelViewSchema, {
        headers: idempotencyHeaders(globalThis.crypto.randomUUID()),
      });
      qc.setQueryData(queryKeys.m66.tripTravel(scope, tripId), view);
      await qc.invalidateQueries({ queryKey: queryKeys.m66.tripJourney(scope, tripId) });
      await qc.invalidateQueries({ queryKey: queryKeys.m66.tripReadiness(scope, tripId) });
      await qc.invalidateQueries({ queryKey: queryKeys.m66.tripGroups(scope, tripId) });
      return view;
    },
  });
}

export function useSaveDrivingRule(tripId: string) {
  return useOnlineTravelWrite<DrivingRuleInput>(
    tripId,
    () => `/trips/${encodeURIComponent(tripId)}/driving-rule`,
    (body) => body,
  );
}

export function useSaveBusTravelPlan(tripId: string) {
  return useOnlineTravelWrite<{ readonly busId: string; readonly body: TripBusTravelPlanInput }>(
    tripId,
    ({ busId }) => `/trips/${encodeURIComponent(tripId)}/buses/${encodeURIComponent(busId)}/travel`,
    ({ body }) => body,
  );
}

export function useSaveHiredBus(tripId: string) {
  return useOnlineTravelWrite<{ readonly busId: string; readonly body: HiredBusInput }>(
    tripId,
    ({ busId }) => `/trips/${encodeURIComponent(tripId)}/buses/${encodeURIComponent(busId)}/hired`,
    ({ body }) => body,
  );
}
