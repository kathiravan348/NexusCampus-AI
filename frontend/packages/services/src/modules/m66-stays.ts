import {
  TripStaysViewSchema,
  type TripRoomPlacementInput,
  type TripStaysPlanInput,
  type TripStaysView,
} from "@nexus/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "../keys";
import { idempotencyHeaders } from "../mutation";
import { useScopedQuery, useServices } from "../query";

const staysPath = (tripId: string) => `/trips/${encodeURIComponent(tripId)}/stays`;

/** Last known room list and duty rota stay readable offline (NEX-833). */
export function useTripStays(tripId: string, enabled = true) {
  return useScopedQuery(
    (s) => queryKeys.m66.tripStays(s, tripId),
    (c, signal) => c.get(staysPath(tripId), TripStaysViewSchema, {}, { signal }),
    enabled,
  );
}

function useOnlineStayWrite<T>(tripId: string, path: string) {
  const { client, scope } = useServices();
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async (body: T): Promise<TripStaysView> => {
      if (!scope) throw new Error("Sign in before writing");
      if (typeof navigator !== "undefined" && !navigator.onLine) throw new Error("Connect to save");
      const view = await client.send("POST", path, body, TripStaysViewSchema, {
        headers: idempotencyHeaders(globalThis.crypto.randomUUID()),
      });
      qc.setQueryData(queryKeys.m66.tripStays(scope, tripId), view);
      await qc.invalidateQueries({ queryKey: queryKeys.m66.tripJourney(scope, tripId) });
      await qc.invalidateQueries({ queryKey: queryKeys.m66.tripReadiness(scope, tripId) });
      return view;
    },
  });
}

export function useSaveStaysPlan(tripId: string) {
  return useOnlineStayWrite<TripStaysPlanInput>(tripId, `${staysPath(tripId)}/plan`);
}

export function useRecordRoomPlacement(tripId: string) {
  return useOnlineStayWrite<TripRoomPlacementInput>(
    tripId,
    `/trips/${encodeURIComponent(tripId)}/room-placements`,
  );
}
