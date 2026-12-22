import {
  TripSchema,
  TripVersionSchema,
  RiskAssessmentSchema,
  TripAiDraftSchema,
  TripConsentSchema,
  TripPaymentSchema,
  TripRefundRunSchema,
  TripRollCallSchema,
  type TripCreateInput,
  type TripInput,
  type TripVersionInput,
  type TripLifecycleInput,
  type RiskAssessmentInput,
  type TripAiDraftDecisionInput,
  type TripConsentInput,
  type TripPaymentInput,
  type TripRollCallInput,
  type TripRollCall,
} from "@nexus/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { Parser } from "../client";
import { queryKeys } from "../keys";
import { idempotencyHeaders, useOutboxMutation } from "../mutation";
import { useServices } from "../query";

function useOnlineWrite<T, R>(
  method: "POST" | "PATCH",
  request: (vars: T) => { path: string; body?: unknown },
  schema: Parser<R>,
  wallet = false,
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
      await qc.invalidateQueries({ queryKey: queryKeys.m66.trips(scope, null).slice(0, -2) });
      if (wallet)
        await qc.invalidateQueries({ queryKey: queryKeys.m56.wallets(scope, null).slice(0, -2) });
      return result;
    },
  });
}

export function useCreateTrip() {
  return useOnlineWrite("POST", (body: TripCreateInput) => ({ path: "/trips", body }), TripSchema);
}
export function useUpdateTrip() {
  return useOnlineWrite(
    "PATCH",
    ({ tripId, input }: { tripId: string; input: TripInput }) => ({
      path: `/trips/${encodeURIComponent(tripId)}`,
      body: input,
    }),
    TripSchema,
  );
}
export function useAddTripVersion() {
  return useOnlineWrite(
    "POST",
    ({ tripId, input }: { tripId: string; input: TripVersionInput }) => ({
      path: `/trips/${encodeURIComponent(tripId)}/versions`,
      body: input,
    }),
    TripVersionSchema,
  );
}
export function useSetExcursionStatus() {
  return useOnlineWrite(
    "POST",
    ({ tripId, input }: { tripId: string; input: TripLifecycleInput }) => ({
      path: `/trips/${encodeURIComponent(tripId)}/status`,
      body: input,
    }),
    TripSchema,
  );
}
export function useAddRiskAssessment() {
  return useOnlineWrite(
    "POST",
    (body: RiskAssessmentInput) => ({ path: "/risk-assessments", body }),
    RiskAssessmentSchema,
  );
}
export function useApproveRiskAssessment() {
  return useOnlineWrite(
    "POST",
    ({ assessmentId }: { assessmentId: string }) => ({
      path: `/risk-assessments/${encodeURIComponent(assessmentId)}/approve`,
    }),
    RiskAssessmentSchema,
  );
}
export function useDecideTripAiDraft() {
  return useOnlineWrite(
    "POST",
    ({ draftId, input }: { draftId: string; input: TripAiDraftDecisionInput }) => ({
      path: `/trip-ai-drafts/${encodeURIComponent(draftId)}/decide`,
      body: input,
    }),
    TripAiDraftSchema,
  );
}
export function useRecordTripConsent() {
  return useOnlineWrite(
    "POST",
    (body: TripConsentInput) => ({ path: "/trip-consents", body }),
    TripConsentSchema,
  );
}
export function usePayTrip() {
  return useOnlineWrite(
    "POST",
    (body: TripPaymentInput) => ({ path: "/trip-payments", body }),
    TripPaymentSchema,
    true,
  );
}
/** Refunds every wallet payment of a cancelled trip; a repeat adds nothing. */
export function useRefundTrip() {
  return useOnlineWrite(
    "POST",
    ({ tripId }: { tripId: string }) => ({
      path: `/trips/${encodeURIComponent(tripId)}/refunds`,
    }),
    TripRefundRunSchema,
    true,
  );
}
export function useRecordTripRollCall() {
  const { scope } = useServices();
  const qc = useQueryClient();
  return useOutboxMutation<TripRollCallInput, TripRollCall>({
    moduleId: "M66",
    operation: "rollcall.record",
    mergeRule: "append-only",
    priority: "high",
    send: async (client, body, key) => {
      const result = await client.send("POST", "/trip-roll-calls", body, TripRollCallSchema, {
        headers: idempotencyHeaders(key),
      });
      if (scope)
        await qc.invalidateQueries({
          queryKey: queryKeys.m66.tripRollCalls(scope, null).slice(0, -1),
        });
      return result;
    },
  });
}
