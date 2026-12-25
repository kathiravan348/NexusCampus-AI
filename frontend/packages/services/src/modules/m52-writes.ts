import {
  BusDutySchema,
  type BusDutyInput,
  DailyTripsResultSchema,
  type DailyTripsInput,
  TransportRouteSchema,
  VehicleSchema,
  DriverAssignmentSchema,
  StopAssignmentSchema,
  TransportTripSchema,
  DelayAlertSchema,
  RouteSuggestionSchema,
  BoardingScanSchema,
  type TransportRouteInput,
  type VehicleInput,
  type DriverAssignmentInput,
  type StopAssignmentInput,
  type TransportTrip,
  type TripStatusInput,
  type DelayAlertInput,
  type RouteSuggestionDecisionInput,
  type BoardingScanInput,
  type BoardingScan,
} from "@nexus/contracts";
import { useMutation, useQueryClient, type QueryKey } from "@tanstack/react-query";
import type { Parser } from "../client";
import { queryKeys, type KeyScope } from "../keys";
import { idempotencyHeaders, useOutboxMutation } from "../mutation";
import { useServices } from "../query";

export function useOnlineWrite<T, R>(
  method: "POST" | "PATCH",
  request: (vars: T) => { path: string; body?: unknown },
  schema: Parser<R>,
  prefix: (scope: KeyScope) => QueryKey,
) {
  const { client, scope } = useServices();
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async (vars: T) => {
      if (!scope) throw new Error("Sign in before writing");
      if (typeof navigator !== "undefined" && !navigator.onLine) throw new Error("Connect to save");
      const { path, body } = request(vars);
      const result = await client.send(method, path, body, schema, {
        headers: idempotencyHeaders(globalThis.crypto.randomUUID()),
      });
      await qc.invalidateQueries({ queryKey: prefix(scope) });
      return result;
    },
  });
}

export function useAddRoute() {
  return useOnlineWrite(
    "POST",
    (body: TransportRouteInput) => ({ path: "/transport-routes", body }),
    TransportRouteSchema,
    (scope) => queryKeys.m52.routes(scope, null).slice(0, -1),
  );
}

export function useUpdateRoute() {
  return useOnlineWrite(
    "PATCH",
    ({ routeId, input }: { routeId: string; input: TransportRouteInput }) => ({
      path: `/transport-routes/${encodeURIComponent(routeId)}`,
      body: input,
    }),
    TransportRouteSchema,
    (scope) => queryKeys.m52.routes(scope, null).slice(0, -1),
  );
}

export function useAddVehicle() {
  return useOnlineWrite(
    "POST",
    (body: VehicleInput) => ({ path: "/vehicles", body }),
    VehicleSchema,
    (scope) => queryKeys.m52.vehicles(scope, null).slice(0, -1),
  );
}

export function useUpdateVehicle() {
  return useOnlineWrite(
    "PATCH",
    ({ vehicleId, input }: { vehicleId: string; input: VehicleInput }) => ({
      path: `/vehicles/${encodeURIComponent(vehicleId)}`,
      body: input,
    }),
    VehicleSchema,
    (scope) => queryKeys.m52.vehicles(scope, null).slice(0, -1),
  );
}

export function useAddDriverAssignment() {
  return useOnlineWrite(
    "POST",
    (body: DriverAssignmentInput) => ({ path: "/driver-assignments", body }),
    DriverAssignmentSchema,
    (scope) => queryKeys.m52.driverAssignments(scope, null).slice(0, -1),
  );
}

export function useAddStopAssignment() {
  return useOnlineWrite(
    "POST",
    (body: StopAssignmentInput) => ({ path: "/stop-assignments", body }),
    StopAssignmentSchema,
    (scope) => queryKeys.m52.stopAssignments(scope, null).slice(0, -1),
  );
}

export function useEndStopAssignment() {
  return useOnlineWrite(
    "POST",
    ({ assignmentId }: { assignmentId: string }) => ({
      path: `/stop-assignments/${encodeURIComponent(assignmentId)}/end`,
    }),
    StopAssignmentSchema,
    (scope) => queryKeys.m52.stopAssignments(scope, null).slice(0, -1),
  );
}

const tripsPrefix = (scope: KeyScope) => queryKeys.m52.trips(scope, null).slice(0, -1);

function tripRequest(tripId: string, input: TripStatusInput) {
  return { path: `/transport-trips/${encodeURIComponent(tripId)}/status`, body: input };
}

/** Cancelling is an office decision and stays online. */
export function useCancelTrip() {
  return useOnlineWrite(
    "POST",
    ({ tripId }: { tripId: string }) => tripRequest(tripId, { action: "cancel" }),
    TransportTripSchema,
    tripsPrefix,
  );
}

export type TripTap = Exclude<TripStatusInput, { action: "cancel" }>;

/** Shows a queued start or end in the lists already on this device, until the server answers. */
function tapped(trip: TransportTrip, input: TripTap): TransportTrip {
  if (input.action === "start") return { ...trip, status: "running", startedAt: input.at };
  const started = trip.startedAt ?? input.at;
  return {
    ...trip,
    status: "completed",
    startedAt: started,
    endedAt: input.at < started ? started : input.at,
    delayMinutes: input.delayMinutes,
  };
}

/** Starts or ends a trip, with or without a signal (L3, D279). One operation, so the end never overtakes the start. */
export function useTapTrip() {
  const { scope } = useServices();
  const qc = useQueryClient();
  const write = useOutboxMutation<{ tripId: string; input: TripTap }, TransportTrip>({
    moduleId: "M52",
    operation: "trip.status",
    mergeRule: "append-only",
    priority: "high",
    send: async (client, { tripId, input }, key) => {
      const { path, body } = tripRequest(tripId, input);
      const result = await client.send("POST", path, body, TransportTripSchema, {
        headers: idempotencyHeaders(key),
      });
      if (scope) await qc.invalidateQueries({ queryKey: tripsPrefix(scope) });
      return result;
    },
  });
  const tap = async (tripId: string, input: TripTap) => {
    const result = await write.mutateAsync({ tripId, input });
    if (result.queued && scope) {
      qc.setQueriesData<{ items: TransportTrip[] }>(
        { queryKey: tripsPrefix(scope) },
        (page) =>
          page && {
            ...page,
            items: page.items.map((trip) => (trip.id === tripId ? tapped(trip, input) : trip)),
          },
      );
    }
    return result;
  };
  return { tap, isPending: write.isPending };
}

export function useSendDelayAlert() {
  return useOnlineWrite(
    "POST",
    (body: DelayAlertInput) => ({ path: "/delay-alerts", body }),
    DelayAlertSchema,
    (scope) => queryKeys.m52.delayAlerts(scope, null).slice(0, -1),
  );
}

export function useDecideRouteSuggestion() {
  return useOnlineWrite(
    "POST",
    ({ suggestionId, input }: { suggestionId: string; input: RouteSuggestionDecisionInput }) => ({
      path: `/route-suggestions/${encodeURIComponent(suggestionId)}/decide`,
      body: input,
    }),
    RouteSuggestionSchema,
    (scope) => queryKeys.m52.routeSuggestions(scope, null).slice(0, -1),
  );
}

export function useRecordBoardingScan() {
  const { scope } = useServices();
  const qc = useQueryClient();
  return useOutboxMutation<BoardingScanInput & { assignedDuty?: boolean }, BoardingScan>({
    moduleId: "M52",
    operation: "boarding.scan",
    mergeRule: "append-only",
    priority: "high",
    send: async (client, body, key) => {
      const { assignedDuty, ...input } = body;
      const result = await client.send(
        "POST",
        assignedDuty ? "/bus-duty-scans" : "/boarding-scans",
        input,
        BoardingScanSchema,
        {
          headers: idempotencyHeaders(key),
        },
      );
      if (scope)
        await qc.invalidateQueries({
          queryKey: queryKeys.m52.boardingScans(scope, null).slice(0, -1),
        });
      if (scope) await qc.invalidateQueries({ queryKey: queryKeys.m52.duties(scope) });
      if (scope)
        await qc.invalidateQueries({ queryKey: queryKeys.m52.clearance(scope, body.tripId) });
      return result;
    },
  });
}

export function useScheduleTrips() {
  return useOnlineWrite(
    "POST",
    (body: DailyTripsInput) => ({ path: "/transport-trips", body }),
    DailyTripsResultSchema,
    tripsPrefix,
  );
}

export function useSetBusDuty(id: string) {
  return useOnlineWrite(
    "POST",
    (body: BusDutyInput) => ({
      path: "/transport-trips/" + encodeURIComponent(id) + "/duty",
      body,
    }),
    BusDutySchema,
    (s) => queryKeys.m52.duty(s, id).slice(0, -2),
  );
}
