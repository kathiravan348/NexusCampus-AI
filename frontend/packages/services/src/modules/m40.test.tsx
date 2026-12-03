import {
  DOUBT,
  DOUBT_ANSWER,
  LEARNER,
  TENANT,
  TEST_SERIES,
  USER,
  WEAK_TOPIC_PLAN,
  resetMockDb,
} from "@nexus/mocks";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  useAnswerDoubt,
  useCloseDoubt,
  useShareWeakTopicPlan,
  useVerifyDoubtAnswer,
  useDoubtAnswers,
  useDoubts,
  useParentReports,
  useTestSeries,
  useTestSeriesRanks,
  useWeakTopicPlans,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => resetMockDb());

describe("M40 hooks", () => {
  it("loads test series, ranks, doubts, answers, weak-topic plans and parent reports", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.apex, userId: USER.axKarthik });
    const { result } = renderHook(
      () => ({
        series: useTestSeries(),
        ranks: useTestSeriesRanks(TEST_SERIES.axCompleted),
        doubts: useDoubts(),
        doubtsByLearner: useDoubts(LEARNER.axVijay),
        answers: useDoubtAnswers(DOUBT.axAiAnswered),
        plans: useWeakTopicPlans(),
        plansByLearner: useWeakTopicPlans(LEARNER.axArun),
        reports: useParentReports(),
        reportsByLearner: useParentReports(LEARNER.axVijay),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(() => {
      const {
        series,
        ranks,
        doubts,
        doubtsByLearner,
        answers,
        plans,
        plansByLearner,
        reports,
        reportsByLearner,
      } = result.current;
      expect(series.data?.total).toBe(3);
      expect(ranks.data?.total).toBe(2);
      expect(doubts.data?.total).toBe(4);
      expect(doubtsByLearner.data?.items).toHaveLength(2);
      expect(answers.data?.total).toBe(1);
      expect(plans.data?.total).toBe(2);
      expect(plansByLearner.data?.items).toHaveLength(1);
      expect(reports.data?.total).toBe(2);
      expect(reportsByLearner.data?.items).toHaveLength(1);
    });
  });
});

describe("M40 staff write hooks (NEX-308)", () => {
  it("keys each write and refreshes doubts, answers and plans", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.apex, userId: USER.axMeena });
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      const { result } = renderHook(
        () => ({
          doubts: useDoubts(),
          answers: useDoubtAnswers(DOUBT.axOpen),
          plans: useWeakTopicPlans(),
          answer: useAnswerDoubt(),
          verify: useVerifyDoubtAnswer(),
          close: useCloseDoubt(),
          share: useShareWeakTopicPlan(),
        }),
        { wrapper: wrapper({ db: freshDb() }) },
      );
      await waitFor(() => {
        expect(result.current.doubts.isSuccess).toBe(true);
        expect(result.current.answers.isSuccess).toBe(true);
        expect(result.current.plans.isSuccess).toBe(true);
      });
      const keys = new Set<string>();

      async function verifyWrite(path: string, mutate: () => Promise<unknown>) {
        fetchSpy.mockClear();
        await act(async () => {
          await mutate();
        });
        const requests = fetchSpy.mock.calls.map(([input, init]) =>
          input instanceof Request ? input : new Request(new URL(input, "http://localhost"), init),
        );
        const write = requests.find(
          (request) => request.method === "POST" && new URL(request.url).pathname.endsWith(path),
        );
        const key = write?.headers.get("Idempotency-Key");
        expect(key).toBeTruthy();
        if (key) keys.add(key);
        const reads = requests
          .filter((request) => request.method === "GET")
          .map((request) => new URL(request.url).pathname);
        expect(reads).toEqual(
          expect.arrayContaining([
            expect.stringMatching(/\/doubts$/),
            expect.stringMatching(/\/answers$/),
            expect.stringMatching(/\/weak-topic-plans$/),
          ]),
        );
      }

      await verifyWrite(`/doubts/${DOUBT.axOpen}/answers`, () =>
        result.current.answer.mutateAsync({ doubtId: DOUBT.axOpen, input: { text: "Try again." } }),
      );
      await waitFor(() => expect(result.current.answers.data?.total).toBe(1));
      await verifyWrite(`/doubts/${DOUBT.axOpen}/close`, () =>
        result.current.close.mutateAsync({ doubtId: DOUBT.axOpen }),
      );
      await verifyWrite(`/weak-topic-plans/${WEAK_TOPIC_PLAN.axDraft}/share`, () =>
        result.current.share.mutateAsync({ planId: WEAK_TOPIC_PLAN.axDraft }),
      );
      // The only AI answer is already checked: the hook surfaces the 409 and still sends a key.
      fetchSpy.mockClear();
      await act(async () => {
        await expect(
          result.current.verify.mutateAsync({
            doubtId: DOUBT.axAiAnswered,
            answerId: DOUBT_ANSWER.axAi,
          }),
        ).rejects.toBeTruthy();
      });
      expect(keys.size).toBe(3);
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
