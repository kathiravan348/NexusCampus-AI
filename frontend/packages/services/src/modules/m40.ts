import {
  DoubtAnswerSchema,
  DoubtSchema,
  PAGE_SIZE_MAX,
  ParentReportSchema,
  TestRankSchema,
  TestSeriesSchema,
  WeakTopicPlanSchema,
  pageSchema,
  type DoubtAnswerInput,
} from "@nexus/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "../keys";
import { idempotencyHeaders } from "../mutation";
import { useScopedQuery, useServices } from "../query";

const all = { pageSize: PAGE_SIZE_MAX };
const TestSeriesPage = pageSchema(TestSeriesSchema);
const TestRankPage = pageSchema(TestRankSchema);
const DoubtPage = pageSchema(DoubtSchema);
const DoubtAnswerPage = pageSchema(DoubtAnswerSchema);
const WeakTopicPlanPage = pageSchema(WeakTopicPlanSchema);
const ParentReportPage = pageSchema(ParentReportSchema);

export function useTestSeries() {
  return useScopedQuery(
    (s) => queryKeys.m40.testSeries(s),
    (c, signal) => c.get("/test-series", TestSeriesPage, all, { signal }),
  );
}

export function useTestSeriesRanks(seriesId: string | null) {
  const path = `/test-series/${encodeURIComponent(seriesId ?? "")}/ranks`;
  return useScopedQuery(
    (s) => queryKeys.m40.testSeriesRanks(s, seriesId),
    (c, signal) => c.get(path, TestRankPage, all, { signal }),
    seriesId !== null,
  );
}

export function useDoubts(learnerId: string | null = null) {
  const query = learnerId === null ? all : { ...all, learnerId };
  return useScopedQuery(
    (s) => queryKeys.m40.doubts(s, learnerId),
    (c, signal) => c.get("/doubts", DoubtPage, query, { signal }),
  );
}

export function useDoubtAnswers(doubtId: string | null) {
  const path = `/doubts/${encodeURIComponent(doubtId ?? "")}/answers`;
  return useScopedQuery(
    (s) => queryKeys.m40.doubtAnswers(s, doubtId),
    (c, signal) => c.get(path, DoubtAnswerPage, all, { signal }),
    doubtId !== null,
  );
}

export function useWeakTopicPlans(learnerId: string | null = null) {
  const query = learnerId === null ? all : { ...all, learnerId };
  return useScopedQuery(
    (s) => queryKeys.m40.weakTopicPlans(s, learnerId),
    (c, signal) => c.get("/weak-topic-plans", WeakTopicPlanPage, query, { signal }),
  );
}

export function useParentReports(learnerId: string | null = null) {
  const query = learnerId === null ? all : { ...all, learnerId };
  return useScopedQuery(
    (s) => queryKeys.m40.parentReports(s, learnerId),
    (c, signal) => c.get("/parent-reports", ParentReportPage, query, { signal }),
  );
}

/** Staff writes (NEX-308, D107): online only, a new `Idempotency-Key` per call. */
function useM40Write<Input, Result>(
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
        // Doubt lists and every doubt's answers share the `doubts` prefix.
        qc.invalidateQueries({ queryKey: queryKeys.m40.doubts(scope, null).slice(0, -2) }),
        qc.invalidateQueries({ queryKey: queryKeys.m40.weakTopicPlans(scope, null).slice(0, -1) }),
      ]);
      return result;
    },
  });
}

const doubtPath = (doubtId: string) => `/doubts/${encodeURIComponent(doubtId)}`;

export function useAnswerDoubt() {
  return useM40Write(
    (client, { doubtId, input }: { doubtId: string; input: DoubtAnswerInput }, options) =>
      client.send("POST", `${doubtPath(doubtId)}/answers`, input, DoubtAnswerSchema, options),
  );
}

export function useVerifyDoubtAnswer() {
  return useM40Write(
    (client, { doubtId, answerId }: { doubtId: string; answerId: string }, options) =>
      client.send(
        "POST",
        `${doubtPath(doubtId)}/answers/${encodeURIComponent(answerId)}/verify`,
        undefined,
        DoubtAnswerSchema,
        options,
      ),
  );
}

export function useCloseDoubt() {
  return useM40Write((client, { doubtId }: { doubtId: string }, options) =>
    client.send("POST", `${doubtPath(doubtId)}/close`, undefined, DoubtSchema, options),
  );
}

export function useShareWeakTopicPlan() {
  return useM40Write((client, { planId }: { planId: string }, options) =>
    client.send(
      "POST",
      `/weak-topic-plans/${encodeURIComponent(planId)}/share`,
      undefined,
      WeakTopicPlanSchema,
      options,
    ),
  );
}
