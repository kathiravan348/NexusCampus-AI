import {
  StudentBusListSchema,
  StudentMarkReceiptSchema,
  TripGroupsViewSchema,
  type StudentLeaderConfirmInput,
  type StudentLeaderMarkInput,
  type StudentLeaderSetupInput,
  type StudentMarkReceipt,
  type TripGroupsPlanInput,
  type TripGroupsView,
  type TripPlacementInput,
} from "@nexus/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "../keys";
import { idempotencyHeaders, useOutboxMutation } from "../mutation";
import { useScopedQuery, useServices } from "../query";

const groupsPath = (tripId: string) => `/trips/${encodeURIComponent(tripId)}/groups`;

/** Last known bus/group placements stay readable offline (NEX-832). */
export function useTripGroups(tripId: string, enabled = true) {
  return useScopedQuery(
    (s) => queryKeys.m66.tripGroups(s, tripId),
    (c, signal) => c.get(groupsPath(tripId), TripGroupsViewSchema, {}, { signal }),
    enabled,
  );
}

export function useStudentBusList(tripId: string, busId: string, enabled = true) {
  return useScopedQuery(
    (s) => queryKeys.m66.studentBusList(s, tripId, busId),
    (c, signal) =>
      c.get(
        `/trips/${encodeURIComponent(tripId)}/buses/${encodeURIComponent(busId)}/student-leader-list`,
        StudentBusListSchema,
        {},
        { signal },
      ),
    enabled && busId.length > 0,
  );
}

function useOnlineGroupWrite<T>(
  tripId: string,
  path: (vars: T) => string,
  body: (vars: T) => unknown,
) {
  const { client, scope } = useServices();
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async (vars: T): Promise<TripGroupsView> => {
      if (!scope) throw new Error("Sign in before writing");
      if (typeof navigator !== "undefined" && !navigator.onLine) throw new Error("Connect to save");
      const view = await client.send("POST", path(vars), body(vars), TripGroupsViewSchema, {
        headers: idempotencyHeaders(globalThis.crypto.randomUUID()),
      });
      qc.setQueryData(queryKeys.m66.tripGroups(scope, tripId), view);
      await qc.invalidateQueries({ queryKey: queryKeys.m66.tripJourney(scope, tripId) });
      await qc.invalidateQueries({ queryKey: queryKeys.m66.tripReadiness(scope, tripId) });
      await qc.invalidateQueries({ queryKey: queryKeys.m66.tripTravel(scope, tripId) });
      return view;
    },
  });
}

export function useSaveTripGroupsPlan(tripId: string) {
  return useOnlineGroupWrite<TripGroupsPlanInput>(
    tripId,
    () => `${groupsPath(tripId)}/plan`,
    (v) => v,
  );
}

export function useRecordTripPlacement(tripId: string) {
  return useOnlineGroupWrite<TripPlacementInput>(
    tripId,
    () => `/trips/${encodeURIComponent(tripId)}/placements`,
    (v) => v,
  );
}

export function useSetTripBusStudentLeader(tripId: string) {
  return useOnlineGroupWrite<{ readonly busId: string; readonly input: StudentLeaderSetupInput }>(
    tripId,
    ({ busId }) =>
      `/trips/${encodeURIComponent(tripId)}/buses/${encodeURIComponent(busId)}/student-leader`,
    ({ input }) => input,
  );
}

export function useProposeStudentLeaderMark() {
  const { scope } = useServices();
  const qc = useQueryClient();
  return useOutboxMutation<StudentLeaderMarkInput, StudentMarkReceipt>({
    moduleId: "M66",
    operation: "journey.studentLeaderMark",
    mergeRule: "append-only",
    priority: "high",
    send: async (client, body, key) => {
      const res = await client.send(
        "POST",
        "/trip-student-leader-marks",
        body,
        StudentMarkReceiptSchema,
        {
          headers: idempotencyHeaders(key),
        },
      );
      if (scope) {
        await qc.invalidateQueries({
          queryKey: queryKeys.m66.studentBusList(scope, body.tripId, body.busId),
        });
      }
      return res;
    },
  });
}

export function useConfirmStudentLeaderMark(tripId: string) {
  const { client, scope } = useServices();
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async ({ markId, deviceId }: { markId: string; deviceId: string }) => {
      if (!scope) throw new Error("Sign in before writing");
      if (typeof navigator !== "undefined" && !navigator.onLine) throw new Error("Connect to save");
      const res = await client.send(
        "POST",
        `/trip-student-leader-marks/${encodeURIComponent(markId)}/confirm`,
        { deviceId } satisfies StudentLeaderConfirmInput,
        StudentMarkReceiptSchema,
        { headers: idempotencyHeaders(globalThis.crypto.randomUUID()) },
      );
      await qc.invalidateQueries({ queryKey: queryKeys.m66.tripGroups(scope, tripId) });
      await qc.invalidateQueries({ queryKey: queryKeys.m66.tripJourney(scope, tripId) });
      return res;
    },
  });
}
