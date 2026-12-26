import {
  DayAwaySchema,
  pageSchema,
  TripOccasionPrefillSchema,
  TripOccasionSyncSchema,
  type LinkedTripOccasionKind,
  type TripOccasionSync,
} from "@nexus/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "../keys";
import { idempotencyHeaders } from "../mutation";
import { NO_PERSIST, useScopedQuery, useServices } from "../query";

const DayAwayPageSchema = pageSchema(DayAwaySchema);

/** Online-only prefill from an M64 event, M65 away/neutral match, or M21 exam (NEX-836). */
export function useTripOccasionPrefill(
  kind: LinkedTripOccasionKind | null,
  sourceId: string | null,
  enabled = true,
) {
  return useScopedQuery(
    (s) => queryKeys.m66.occasionPrefill(s, kind ?? "", sourceId ?? ""),
    (c, signal) =>
      c.get(
        "/trips/occasion-prefill",
        TripOccasionPrefillSchema,
        { kind: kind ?? "", sourceId: sourceId ?? "" },
        { signal },
      ),
    enabled && kind !== null && Boolean(sourceId),
    NO_PERSIST,
  );
}

/** Source learner diff & cancellation status for a linked trip (NEX-836). */
export function useTripOccasionSync(tripId: string, enabled = true) {
  return useScopedQuery(
    (s) => queryKeys.m66.occasionSync(s, tripId),
    (c, signal) =>
      c.get(
        `/trips/${encodeURIComponent(tripId)}/occasion-sync`,
        TripOccasionSyncSchema,
        {},
        { signal },
      ),
    enabled && tripId.length > 0,
    NO_PERSIST,
  );
}

/** Manager action to update a planning/open_for_consent trip's learners from its source (NEX-836). */
export function useApplyTripOccasionSync(tripId: string) {
  const { client, scope } = useServices();
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async (): Promise<TripOccasionSync> => {
      if (!scope) throw new Error("Sign in before writing");
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        throw new Error("Connect to save");
      }
      const view = await client.send(
        "POST",
        `/trips/${encodeURIComponent(tripId)}/occasion-sync`,
        {},
        TripOccasionSyncSchema,
        { headers: idempotencyHeaders(globalThis.crypto.randomUUID()) },
      );
      qc.setQueryData(queryKeys.m66.occasionSync(scope, tripId), view);
      await qc.invalidateQueries({ queryKey: [scope.tenantId, scope.userId, "m66", "trips"] });
      await qc.invalidateQueries({ queryKey: queryKeys.m66.tripJourney(scope, tripId) });
      await qc.invalidateQueries({ queryKey: queryKeys.m66.tripReadiness(scope, tripId) });
      return view;
    },
  });
}

/** Read-only M17 class attendance days-away suggestions from M66 trips (NEX-836). */
export function useDaysAway(sessionId: string, enabled = true) {
  return useScopedQuery(
    (s) => queryKeys.m17.daysAway(s, sessionId),
    (c, signal) =>
      c.get(
        `/attendance-sessions/${encodeURIComponent(sessionId)}/days-away`,
        DayAwayPageSchema,
        { page: 1, pageSize: 500 },
        { signal },
      ),
    enabled && sessionId.length > 0,
    NO_PERSIST,
  );
}
