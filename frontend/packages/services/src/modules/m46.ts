import {
  EngagementSnapshotSchema,
  InterventionSchema,
  PAGE_SIZE_MAX,
  RiskScoreSchema,
  pageSchema,
  type InterventionCreate,
  type InterventionUpdate,
  type RiskLevel,
  type RiskReviewInput,
} from "@nexus/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "../keys";
import { idempotencyHeaders } from "../mutation";
import { useScopedQuery, useServices } from "../query";

const all = { pageSize: PAGE_SIZE_MAX };
const EngagementSnapshotPage = pageSchema(EngagementSnapshotSchema);
const RiskScorePage = pageSchema(RiskScoreSchema);
const InterventionPage = pageSchema(InterventionSchema);

export function useEngagementSnapshots(learnerId: string | null = null) {
  const query = learnerId === null ? all : { ...all, learnerId };
  return useScopedQuery(
    (s) => queryKeys.m46.engagementSnapshots(s, learnerId),
    (c, signal) => c.get("/engagement", EngagementSnapshotPage, query, { signal }),
  );
}

export function useRiskScores(learnerId: string | null = null, level: RiskLevel | null = null) {
  const query = {
    ...all,
    ...(learnerId === null ? {} : { learnerId }),
    ...(level === null ? {} : { level }),
  };
  return useScopedQuery(
    (s) => queryKeys.m46.riskScores(s, learnerId, level),
    (c, signal) => c.get("/risk-scores", RiskScorePage, query, { signal }),
  );
}

export function useRiskScore(riskScoreId: string | null) {
  const path = `/risk-scores/${encodeURIComponent(riskScoreId ?? "")}`;
  return useScopedQuery(
    (s) => queryKeys.m46.riskScore(s, riskScoreId),
    (c, signal) => c.get(path, RiskScoreSchema, undefined, { signal }),
    riskScoreId !== null,
  );
}

export function useInterventions(learnerId: string | null = null) {
  const query = learnerId === null ? all : { ...all, learnerId };
  return useScopedQuery(
    (s) => queryKeys.m46.interventions(s, learnerId),
    (c, signal) => c.get("/interventions", InterventionPage, query, { signal }),
  );
}

function useM46Write<Input, Result>(
  send: (
    client: ReturnType<typeof useServices>["client"],
    input: Input,
    options: { headers: ReturnType<typeof idempotencyHeaders> },
  ) => Promise<Result>,
) {
  const { client, scope } = useServices();
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async (input: Input) => {
      if (!scope) throw new Error("Sign in before writing");
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        throw new Error("Connect to save");
      }
      const result = await send(client, input, {
        headers: idempotencyHeaders(globalThis.crypto.randomUUID()),
      });
      await Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.m46.riskScore(scope, null).slice(0, -1) }),
        qc.invalidateQueries({ queryKey: queryKeys.m46.interventions(scope, null).slice(0, -1) }),
      ]);
      return result;
    },
  });
}

export function useReviewRiskScore() {
  return useM46Write(
    (client, { riskScoreId, input }: { riskScoreId: string; input: RiskReviewInput }, options) =>
      client.send(
        "POST",
        `/risk-scores/${encodeURIComponent(riskScoreId)}/review`,
        input,
        RiskScoreSchema,
        options,
      ),
  );
}

export function useCreateIntervention() {
  return useM46Write((client, { input }: { input: InterventionCreate }, options) =>
    client.send("POST", "/interventions", input, InterventionSchema, options),
  );
}

export function useUpdateIntervention() {
  return useM46Write(
    (
      client,
      { interventionId, input }: { interventionId: string; input: InterventionUpdate },
      options,
    ) =>
      client.send(
        "PATCH",
        `/interventions/${encodeURIComponent(interventionId)}`,
        input,
        InterventionSchema,
        options,
      ),
  );
}
