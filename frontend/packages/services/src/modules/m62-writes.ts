import {
  BehaviourPointSchema,
  BehaviourIncidentSchema,
  CounsellingSessionSchema,
  SafeguardingCaseSchema,
  SafeguardingChronologyEntrySchema,
  RiskSignalSchema,
  RiskSignalSettingSchema,
  type BehaviourPointInput,
  type BehaviourIncidentInput,
  type BehaviourIncidentEscalateInput,
  type CounsellingSessionInput,
  type CounsellingSessionUpdateInput,
  type SafeguardingCaseInput,
  type SafeguardingCaseUpdateInput,
  type SafeguardingChronologyInput,
  type RiskDecisionInput,
  type RiskSignalSettingInput,
} from "@nexus/contracts";
import { useMutation, useQueryClient, type QueryKey } from "@tanstack/react-query";
import type { Parser } from "../client";
import { queryKeys, type KeyScope } from "../keys";
import { idempotencyHeaders, useOutboxMutation } from "../mutation";
import { useScopedQuery, useServices } from "../query";

const points = (s: KeyScope) => queryKeys.m62.behaviourPoints(s, null).slice(0, -1);
const incidents = (s: KeyScope) => queryKeys.m62.behaviourIncidents(s, null).slice(0, -2);
const sessions = (s: KeyScope) => queryKeys.m62.counsellingSessions(s, null).slice(0, -1);
const cases = (s: KeyScope) => queryKeys.m62.safeguardingCases(s, null).slice(0, -2);
const signals = (s: KeyScope) => queryKeys.m62.riskSignals(s, null).slice(0, -1);

function useOnlineWrite<T, R>(
  method: "POST" | "PATCH" | "PUT",
  request: (vars: T) => { path: string; body: unknown },
  schema: Parser<R>,
  ...prefixes: ((scope: KeyScope) => QueryKey)[]
) {
  const { client, scope } = useServices();
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async (vars: T) => {
      if (!scope) throw new Error("Sign in before writing");
      if (typeof navigator !== "undefined" && navigator.onLine === false)
        throw new Error("Connect to save");
      const { path, body } = request(vars);
      const result = await client.send(method, path, body, schema, {
        headers: idempotencyHeaders(globalThis.crypto.randomUUID()),
      });
      await Promise.all(
        prefixes.map((prefix) => qc.invalidateQueries({ queryKey: prefix(scope) })),
      );
      return result;
    },
  });
}

export function useAwardBehaviourPoint() {
  const { scope } = useServices();
  const qc = useQueryClient();
  return useOutboxMutation({
    moduleId: "M62",
    operation: "behaviour.award",
    mergeRule: "append-only",
    send: async (client, body: BehaviourPointInput, key) => {
      const result = await client.send("POST", "/behaviour-points", body, BehaviourPointSchema, {
        headers: idempotencyHeaders(key),
      });
      if (scope) await qc.invalidateQueries({ queryKey: points(scope) });
      return result;
    },
  });
}

export function useReportBehaviourIncident() {
  return useOnlineWrite(
    "POST",
    (body: BehaviourIncidentInput) => ({ path: "/behaviour-incidents", body }),
    BehaviourIncidentSchema,
    incidents,
  );
}
export function useEscalateBehaviourIncident() {
  return useOnlineWrite(
    "POST",
    ({ incidentId, input }: { incidentId: string; input: BehaviourIncidentEscalateInput }) => ({
      path: `/behaviour-incidents/${encodeURIComponent(incidentId)}/escalate`,
      body: input,
    }),
    SafeguardingCaseSchema,
    incidents,
    cases,
  );
}
export function useAddCounsellingSession() {
  return useOnlineWrite(
    "POST",
    (body: CounsellingSessionInput) => ({ path: "/counselling-sessions", body }),
    CounsellingSessionSchema,
    sessions,
  );
}
export function useUpdateCounsellingSession() {
  return useOnlineWrite(
    "PATCH",
    ({ sessionId, input }: { sessionId: string; input: CounsellingSessionUpdateInput }) => ({
      path: `/counselling-sessions/${encodeURIComponent(sessionId)}`,
      body: input,
    }),
    CounsellingSessionSchema,
    sessions,
  );
}
export function useOpenSafeguardingCase() {
  return useOnlineWrite(
    "POST",
    (body: SafeguardingCaseInput) => ({ path: "/safeguarding-cases", body }),
    SafeguardingCaseSchema,
    cases,
  );
}
export function useUpdateSafeguardingCase() {
  return useOnlineWrite(
    "PATCH",
    ({ caseId, input }: { caseId: string; input: SafeguardingCaseUpdateInput }) => ({
      path: `/safeguarding-cases/${encodeURIComponent(caseId)}`,
      body: input,
    }),
    SafeguardingCaseSchema,
    cases,
  );
}
export function useAddChronologyEntry() {
  return useOnlineWrite(
    "POST",
    ({ caseId, input }: { caseId: string; input: SafeguardingChronologyInput }) => ({
      path: `/safeguarding-cases/${encodeURIComponent(caseId)}/chronology`,
      body: input,
    }),
    SafeguardingChronologyEntrySchema,
    cases,
  );
}
export function useDecideRiskSignal() {
  return useOnlineWrite(
    "POST",
    ({ signalId, input }: { signalId: string; input: RiskDecisionInput }) => ({
      path: `/risk-signals/${encodeURIComponent(signalId)}/decide`,
      body: input,
    }),
    RiskSignalSchema,
    signals,
  );
}
export function useSetRiskSignalSetting() {
  return useOnlineWrite(
    "PUT",
    (body: RiskSignalSettingInput) => ({ path: "/risk-signal-setting", body }),
    RiskSignalSettingSchema,
    queryKeys.m62.riskSignalSetting,
    signals,
  );
}
export function useRiskSignalSetting() {
  return useScopedQuery(queryKeys.m62.riskSignalSetting, (client, signal) =>
    client.get("/risk-signal-setting", RiskSignalSettingSchema, undefined, { signal }),
  );
}
