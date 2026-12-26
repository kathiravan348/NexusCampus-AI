import { TripMessagesSchema, TripReadinessSchema } from "@nexus/contracts";
import { queryKeys } from "../keys";
import { useScopedQuery } from "../query";

const tripPath = (tripId: string) => `/trips/${encodeURIComponent(tripId)}`;

/** What is still open before a trip leaves (managers and trip staff; worked out by the server on each read). */
export function useTripReadiness(tripId: string, enabled = true) {
  return useScopedQuery(
    (s) => queryKeys.m66.tripReadiness(s, tripId),
    (c, signal) => c.get(`${tripPath(tripId)}/readiness`, TripReadinessSchema, {}, { signal }),
    enabled,
  );
}

/** Completed counts of the caller's own children: left school, reached the place, back at school. */
export function useTripMessages(tripId: string, enabled = true) {
  return useScopedQuery(
    (s) => queryKeys.m66.tripMessages(s, tripId),
    (c, signal) => c.get(`${tripPath(tripId)}/messages`, TripMessagesSchema, {}, { signal }),
    enabled,
  );
}
