import { TENANT, USER, resetMockDb } from "@nexus/mocks";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  useCreateIntervention,
  useEngagementSnapshots,
  useInterventions,
  useReviewRiskScore,
  useRiskScore,
  useRiskScores,
  useUpdateIntervention,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => resetMockDb());

describe("M46 hooks", () => {
  it("loads engagement snapshots, active risk scores and interventions", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const { result } = renderHook(
      () => {
        const engagement = useEngagementSnapshots();
        const riskScores = useRiskScores();
        const interventions = useInterventions();
        const score = riskScores.data?.items[0];
        const learnerId = score?.learnerId ?? null;
        const riskScoreId = score?.id ?? null;
        const interventionLearnerId = interventions.data?.items[0]?.learnerId ?? null;
        return {
          engagement,
          engagementByLearner: useEngagementSnapshots(learnerId),
          riskScores,
          riskScoresByFilter: useRiskScores(learnerId, "low"),
          highRiskScores: useRiskScores(null, "high"),
          riskScore: useRiskScore(riskScoreId),
          interventions,
          interventionsByLearner: useInterventions(interventionLearnerId),
        };
      },
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(() => {
      const {
        engagement,
        engagementByLearner,
        riskScores,
        riskScoresByFilter,
        highRiskScores,
        riskScore,
        interventions,
        interventionsByLearner,
      } = result.current;
      expect(engagement.data?.total).toBe(2);
      expect(engagementByLearner.data?.items).toHaveLength(1);
      expect(riskScores.data?.total).toBe(2);
      expect(riskScoresByFilter.data?.items).toEqual(riskScores.data?.items);
      expect(highRiskScores.data?.total).toBe(0);
      expect(riskScore.data?.aiGenerated).toBe(true);
      expect(riskScore.data?.level).toBe("low");
      expect(interventions.data?.total).toBe(1);
      expect(interventionsByLearner.data?.items).toEqual(interventions.data?.items);
    });
  });

  it("keys each write and refreshes the risk and intervention lists", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      const { result } = renderHook(
        () => ({
          scores: useRiskScores(),
          interventions: useInterventions(),
          review: useReviewRiskScore(),
          create: useCreateIntervention(),
          update: useUpdateIntervention(),
        }),
        { wrapper: wrapper({ db: freshDb() }) },
      );
      await waitFor(() => {
        expect(result.current.scores.isSuccess).toBe(true);
        expect(result.current.interventions.isSuccess).toBe(true);
      });
      const score = result.current.scores.data!.items[0]!;
      const intervention = result.current.interventions.data!.items[0]!;
      const keys = new Set<string>();

      async function verifyWrite(
        path: string,
        method: string,
        response: unknown,
        mutate: () => Promise<unknown>,
      ) {
        fetchSpy.mockClear();
        fetchSpy.mockResolvedValueOnce(Response.json(response));
        await act(async () => {
          await mutate();
        });
        const requests = fetchSpy.mock.calls.map(([input, init]) =>
          input instanceof Request ? input : new Request(new URL(input, "http://localhost"), init),
        );
        const write = requests.find(
          (request) => request.method === method && new URL(request.url).pathname.endsWith(path),
        );
        const key = write?.headers.get("Idempotency-Key");
        expect(key).toBeTruthy();
        if (key) keys.add(key);
        const reads = requests
          .filter((request) => request.method === "GET")
          .map((request) => new URL(request.url).pathname);
        expect(reads).toEqual(
          expect.arrayContaining([
            expect.stringMatching(/\/risk-scores$/),
            expect.stringMatching(/\/interventions$/),
          ]),
        );
      }

      const review = () =>
        result.current.review.mutateAsync({
          riskScoreId: score.id,
          input: { status: "confirmed", reviewNote: null },
        });
      const reviewPath = `/risk-scores/${score.id}/review`;
      await verifyWrite(reviewPath, "POST", score, review);
      await verifyWrite(reviewPath, "POST", score, review);

      await verifyWrite("/interventions", "POST", intervention, () =>
        result.current.create.mutateAsync({
          input: {
            learnerId: score.learnerId,
            riskScoreId: null,
            kind: "meeting",
            title: "Check-in",
            plan: "Agree on the next steps.",
            ownerStaffProfileId: intervention.ownerStaffProfileId,
            startOn: intervention.startOn,
            reviewOn: null,
          },
        }),
      );
      await verifyWrite(`/interventions/${intervention.id}`, "PATCH", intervention, () =>
        result.current.update.mutateAsync({
          interventionId: intervention.id,
          input: { status: "completed", reviewOn: null, outcome: "A plan was agreed." },
        }),
      );
      expect(keys.size).toBe(4);
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
