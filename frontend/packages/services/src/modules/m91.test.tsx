import { LEARNER, TENANT, USER, mockDb, resetMockDb } from "@nexus/mocks";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  useAnswerMediaConsent,
  useLearnerMediaConsents,
  useMediaItems,
  usePortfolio,
  usePortfolioEntries,
  usePortfolioExports,
  usePortfolios,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => {
  vi.restoreAllMocks();
  resetMockDb();
});

describe("M91 hooks", () => {
  it("loads media items, learner media consents, portfolios, entries and exports", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.littleSteps, userId: USER.lsPriya });
    const { result } = renderHook(
      () => {
        const media = useMediaItems();
        const consents = useLearnerMediaConsents();
        const portfolios = usePortfolios();
        const consentLearnerId = consents.data?.items[0]?.learnerId ?? null;
        const firstPortfolio = portfolios.data?.items[0];
        const portfolioId = firstPortfolio?.id ?? null;
        const portfolioLearnerId = firstPortfolio?.learnerId ?? null;
        return {
          media,
          consents,
          consentsByLearner: useLearnerMediaConsents(consentLearnerId),
          portfolios,
          portfoliosByLearner: usePortfolios(portfolioLearnerId),
          portfolio: usePortfolio(portfolioId),
          entries: usePortfolioEntries(portfolioId),
          exportsQuery: usePortfolioExports(portfolioId),
        };
      },
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(() => {
      const {
        media,
        consents,
        consentsByLearner,
        portfolios,
        portfoliosByLearner,
        portfolio,
        entries,
        exportsQuery,
      } = result.current;
      expect(media.data?.total).toBe(2);
      expect(consents.data?.total).toBe(2);
      expect(consentsByLearner.data?.items).toHaveLength(1);
      expect(portfolios.data?.total).toBe(1);
      expect(portfoliosByLearner.data?.items).toHaveLength(1);
      expect(portfolio.data?.visibility).toBe("learner_and_family");
      expect(entries.data?.total).toBe(2);
      expect(exportsQuery.data?.total).toBe(2);
    });
  });

  it("sends idempotency keys and refreshes both learner media consent lists", async () => {
    const ishaan = mockDb.learners.find((row) => row.id === LEARNER.lsIshaan)!;
    const rel = mockDb.guardianRelationships.find(
      (row) => row.tenantId === TENANT.littleSteps && row.learnerPersonId === ishaan.personId,
    )!;
    mockDb.users.find((row) => row.id === USER.lsPriya)!.personId = rel.guardianPersonId;
    signInAs({ ...ADMIN, tenantId: TENANT.littleSteps, userId: USER.lsPriya });

    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const { result } = renderHook(
      () => ({
        allConsents: useLearnerMediaConsents(),
        learnerConsents: useLearnerMediaConsents(LEARNER.lsIshaan),
        answer: useAnswerMediaConsent(LEARNER.lsIshaan),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    const allStatus = () => {
      const items = result.current.allConsents.data?.items ?? [];
      return items.find((row) => row.learnerId === LEARNER.lsIshaan)?.status;
    };

    await waitFor(() => {
      expect(result.current.allConsents.isSuccess).toBe(true);
      expect(result.current.learnerConsents.isSuccess).toBe(true);
    });
    expect(result.current.learnerConsents.data?.items[0]?.status).toBe("allowed");
    expect(allStatus()).toBe("allowed");

    await act(async () => {
      await result.current.answer.mutateAsync({ status: "opted_out" });
    });
    await waitFor(() => {
      expect(result.current.learnerConsents.data?.items[0]?.status).toBe("opted_out");
      expect(allStatus()).toBe("opted_out");
    });

    await act(async () => {
      await result.current.answer.mutateAsync({ status: "allowed" });
    });
    await waitFor(() => {
      expect(result.current.learnerConsents.data?.items[0]?.status).toBe("allowed");
      expect(allStatus()).toBe("allowed");
    });

    const writeKeys = fetchSpy.mock.calls.flatMap(([request, init]) => {
      const source = request instanceof Request ? request : undefined;
      if ((init?.method ?? source?.method) !== "PUT") return [];
      return [new Headers(init?.headers ?? source?.headers).get("Idempotency-Key")];
    });
    expect(writeKeys).toEqual([expect.stringMatching(/\S/), expect.stringMatching(/\S/)]);
    expect(new Set(writeKeys).size).toBe(2);
  });

  it("lets a guardian read their own child's media-sharing answer (D93)", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.littleSteps, userId: USER.lsSunita });
    const { result } = renderHook(() => useLearnerMediaConsents(LEARNER.lsIshaan), {
      wrapper: wrapper({ db: freshDb() }),
    });
    await waitFor(() =>
      expect(result.current.data?.items.map((row) => row.learnerId)).toEqual([LEARNER.lsIshaan]),
    );
  });
});
