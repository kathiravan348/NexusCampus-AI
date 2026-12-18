import {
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

function useOnlineWrite<T, R>(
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

export function useSetTripStatus() {
  return useOnlineWrite(
    "POST",
    ({ tripId, input }: { tripId: string; input: TripStatusInput }) => ({
      path: `/transport-trips/${encodeURIComponent(tripId)}/status`,
      body: input,
    }),
    TransportTripSchema,
    (scope) => queryKeys.m52.trips(scope, null).slice(0, -1),
  );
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
  return useOutboxMutation<BoardingScanInput, BoardingScan>({
    moduleId: "M52",
    operation: "boarding.scan",
    mergeRule: "append-only",
    priority: "high",
    send: async (client, body, key) => {
      const result = await client.send("POST", "/boarding-scans", body, BoardingScanSchema, {
        headers: idempotencyHeaders(key),
      });
      if (scope)
        await qc.invalidateQueries({
          queryKey: queryKeys.m52.boardingScans(scope, null).slice(0, -1),
        });
      return result;
    },
  });
}
