import { PAGE_SIZE_MAX, TripMedicalSummarySchema, pageSchema } from "@nexus/contracts";
import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "../keys";
import { NO_PERSIST, useServices } from "../query";

const TripMedicalSummaryPage = pageSchema(TripMedicalSummarySchema);

/**
 * Trip leader's medical summary (M66, NEX-727, D233).
 * Uses `useQuery` directly because each read is audited and health data must not stay in memory or on the device:
 * `NO_PERSIST` keeps it out of IndexedDB, `gcTime: 0` drops it on unmount, and retries/refetches are disabled.
 */
export function useTripMedicalSummaries(tripId: string) {
  const { client, scope } = useServices();
  return useQuery({
    queryKey: scope ? queryKeys.m66.tripMedicalSummaries(scope, { tripId }) : ["signed-out"],
    queryFn: ({ signal }) =>
      client.get(
        "/trip-medical-summaries",
        TripMedicalSummaryPage,
        { pageSize: PAGE_SIZE_MAX, tripId },
        { signal },
      ),
    enabled: scope !== null,
    meta: NO_PERSIST,
    gcTime: 0,
    staleTime: Infinity,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}
