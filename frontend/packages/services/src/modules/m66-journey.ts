import {
  JourneyExceptionsSchema,
  JourneyViewSchema,
  type JourneyClearanceInput,
  type JourneyMarkInput,
  type JourneyPlanInput,
  type JourneyView,
} from "@nexus/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "../keys";
import { idempotencyHeaders, useOutboxMutation } from "../mutation";
import { NO_PERSIST, useScopedQuery, useServices } from "../query";

const journeyPath = (tripId: string) => `/trips/${encodeURIComponent(tripId)}/journey`;

/**
 * Offline-capable journey checkpoint view (M66, L2). Contains zero sealed free-text so it is safe
 * to keep in the persisted query cache for the whole journey.
 */
export function useTripJourney(tripId: string, enabled = true) {
  return useScopedQuery(
    (s) => queryKeys.m66.tripJourney(s, tripId),
    (c, signal) => c.get(journeyPath(tripId), JourneyViewSchema, {}, { signal }),
    enabled,
  );
}

/**
 * Audited, online-only read of sealed leader exception reasons (`Cache-Control: no-store`,
 * `NO_PERSIST`, `gcTime: 0`).
 */
export function useTripJourneyExceptions(tripId: string, enabled: boolean) {
  const { client, scope } = useServices();
  return useQuery({
    queryKey: scope ? queryKeys.m66.tripJourneyExceptions(scope, tripId) : ["signed-out"],
    queryFn: ({ signal }) =>
      client.get(`${journeyPath(tripId)}/exceptions`, JourneyExceptionsSchema, {}, { signal }),
    enabled: scope !== null && enabled,
    meta: NO_PERSIST,
    gcTime: 0,
    staleTime: Infinity,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

export function useSaveJourneyPlan(tripId: string) {
  const { client, scope } = useServices();
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async (body: JourneyPlanInput) => {
      if (!scope) throw new Error("Sign in before writing");
      if (typeof navigator !== "undefined" && !navigator.onLine) throw new Error("Connect to save");
      const view = await client.send(
        "POST",
        `${journeyPath(tripId)}/plan`,
        body,
        JourneyViewSchema,
        { headers: idempotencyHeaders(globalThis.crypto.randomUUID()) },
      );
      qc.setQueryData(queryKeys.m66.tripJourney(scope, tripId), view);
      await qc.invalidateQueries({ queryKey: queryKeys.m66.trips(scope, null).slice(0, -2) });
      return view;
    },
  });
}

export function useRecordJourneyMark() {
  const { scope } = useServices();
  const qc = useQueryClient();
  return useOutboxMutation<JourneyMarkInput, JourneyView>({
    moduleId: "M66",
    operation: "journey.mark",
    mergeRule: "append-only",
    priority: "high",
    send: async (client, body, key) => {
      const view = await client.send("POST", "/trip-journey-marks", body, JourneyViewSchema, {
        headers: idempotencyHeaders(key),
      });
      if (scope) {
        qc.setQueryData(queryKeys.m66.tripJourney(scope, body.tripId), view);
        await qc.invalidateQueries({ queryKey: queryKeys.m66.tripStays(scope, body.tripId) });
        await qc.invalidateQueries({ queryKey: queryKeys.m66.tripMovements(scope, body.tripId) });
      }
      return view;
    },
  });
}

export function useRecordJourneyClearance() {
  const { scope } = useServices();
  const qc = useQueryClient();
  return useOutboxMutation<JourneyClearanceInput, JourneyView>({
    moduleId: "M66",
    operation: "journey.clearance",
    mergeRule: "append-only",
    priority: "high",
    send: async (client, body, key) => {
      const view = await client.send("POST", "/trip-journey-clearances", body, JourneyViewSchema, {
        headers: idempotencyHeaders(key),
      });
      if (scope) {
        qc.setQueryData(queryKeys.m66.tripJourney(scope, body.tripId), view);
        await qc.invalidateQueries({ queryKey: queryKeys.m66.tripStays(scope, body.tripId) });
        await qc.invalidateQueries({ queryKey: queryKeys.m66.trips(scope, null).slice(0, -2) });
      }
      return view;
    },
  });
}
