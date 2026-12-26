import {
  TripMovementsViewSchema,
  type MissingSettingInput,
  type TripMissingActionInput,
  type TripMissingEscalateInput,
  type TripMovementInput,
  type TripMovementsView,
} from "@nexus/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "../keys";
import { idempotencyHeaders, useOutboxMutation } from "../mutation";
import { useScopedQuery, useServices } from "../query";

const movementsPath = (tripId: string) => `/trips/${encodeURIComponent(tripId)}/movements`;

/**
 * Offline-capable movements, steps, call list and missing-learner cases (NEX-834, L2).
 * Contains no court notes or sealed text, so it stays readable offline for the timer and steps.
 */
export function useTripMovements(tripId: string, enabled = true) {
  return useScopedQuery(
    (s) => queryKeys.m66.tripMovements(s, tripId),
    (c, signal) => c.get(movementsPath(tripId), TripMovementsViewSchema, {}, { signal }),
    enabled,
  );
}

/**
 * Records a trip movement. Handovers are online-only (`onlineOnly`, D316) because only the server
 * knows current pickup rights and court restrictions; joining, hospital and return queue offline.
 */
export function useRecordTripMovement() {
  const { scope } = useServices();
  const qc = useQueryClient();
  return useOutboxMutation<TripMovementInput, TripMovementsView>({
    moduleId: "M66",
    operation: "journey.movement",
    mergeRule: "append-only",
    priority: "high",
    onlineOnly: (vars) => vars.kind === "handed_over",
    send: async (client, body, key) => {
      const view = await client.send("POST", "/trip-movements", body, TripMovementsViewSchema, {
        headers: idempotencyHeaders(key),
      });
      if (scope) {
        qc.setQueryData(queryKeys.m66.tripMovements(scope, body.tripId), view);
        await qc.invalidateQueries({ queryKey: queryKeys.m66.tripJourney(scope, body.tripId) });
        await qc.invalidateQueries({ queryKey: queryKeys.m66.tripReadiness(scope, body.tripId) });
      }
      return view;
    },
  });
}

export function useUpdateMissingSetting(tripId: string) {
  const { client, scope } = useServices();
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async (body: MissingSettingInput): Promise<TripMovementsView> => {
      if (!scope) throw new Error("Sign in before writing");
      if (typeof navigator !== "undefined" && !navigator.onLine) throw new Error("Connect to save");
      const view = await client.send(
        "POST",
        `/trips/${encodeURIComponent(tripId)}/missing-setting`,
        body,
        TripMovementsViewSchema,
        { headers: idempotencyHeaders(globalThis.crypto.randomUUID()) },
      );
      qc.setQueryData(queryKeys.m66.tripMovements(scope, tripId), view);
      return view;
    },
  });
}

export interface MissingCaseActionVars {
  readonly tripId: string;
  readonly caseId: string;
  readonly body: TripMissingActionInput;
}

export function useRecordMissingAction() {
  const { scope } = useServices();
  const qc = useQueryClient();
  return useOutboxMutation<MissingCaseActionVars, TripMovementsView>({
    moduleId: "M66",
    operation: "journey.missingAction",
    mergeRule: "append-only",
    priority: "high",
    send: async (client, { tripId, caseId, body }, key) => {
      const view = await client.send(
        "POST",
        `/trip-missing-cases/${encodeURIComponent(caseId)}/actions`,
        body,
        TripMovementsViewSchema,
        { headers: idempotencyHeaders(key) },
      );
      if (scope) {
        qc.setQueryData(queryKeys.m66.tripMovements(scope, tripId), view);
      }
      return view;
    },
  });
}

export function useEscalateMissingCase(tripId: string) {
  const { client, scope } = useServices();
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async ({
      caseId,
      body,
    }: {
      readonly caseId: string;
      readonly body: TripMissingEscalateInput;
    }): Promise<TripMovementsView> => {
      if (!scope) throw new Error("Sign in before writing");
      if (typeof navigator !== "undefined" && !navigator.onLine) throw new Error("Connect to save");
      const view = await client.send(
        "POST",
        `/trip-missing-cases/${encodeURIComponent(caseId)}/escalate`,
        body,
        TripMovementsViewSchema,
        { headers: idempotencyHeaders(globalThis.crypto.randomUUID()) },
      );
      qc.setQueryData(queryKeys.m66.tripMovements(scope, tripId), view);
      await qc.invalidateQueries({ queryKey: queryKeys.m85.events(scope, null).slice(0, -2) });
      return view;
    },
  });
}
