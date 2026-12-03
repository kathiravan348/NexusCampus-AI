import {
  CATALOGUE_RECORD,
  LEARNER,
  LIBRARY_COPY,
  LIBRARY_HOLD,
  LIBRARY_LOAN,
  TENANT,
  USER,
  mockDb,
  resetMockDb,
} from "@nexus/mocks";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  useCancelHold,
  useCatalogueRecord,
  useCatalogueRecords,
  useHolds,
  useIssueLoan,
  useLibraryCopies,
  useLibraryFines,
  useLoans,
  usePlaceHold,
  useReadingRecommendations,
  useRenewLoan,
  useReturnLoan,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => resetMockDb());

describe("M39 hooks", () => {
  it("loads catalogue records, copies, loans, holds, fines and recommendations", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const { result } = renderHook(
      () => {
        const records = useCatalogueRecords();
        const recordId = records.data?.items[0]?.id ?? null;
        const loans = useLoans();
        const borrowerProfileId = loans.data?.items[0]?.borrowerProfileId ?? null;
        return {
          records,
          record: useCatalogueRecord(recordId),
          copies: useLibraryCopies(recordId),
          loans,
          loansByBorrower: useLoans(borrowerProfileId),
          holds: useHolds(),
          fines: useLibraryFines(),
          recommendations: useReadingRecommendations(),
        };
      },
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(() => {
      const r = result.current;
      expect(r.records.data?.total).toBe(2);
      expect(r.record.data?.id).toBe(CATALOGUE_RECORD.rvPonds);
      expect(r.copies.data?.total).toBe(4);
      expect(r.loans.data?.total).toBe(3);
      expect(r.loansByBorrower.data?.items).toHaveLength(1);
      expect(r.holds.data?.total).toBe(3);
      expect(r.fines.data?.total).toBe(1);
      expect(r.recommendations.data?.total).toBe(1);
    });
  });
});

function postsOf(spy: { mock: { calls: readonly Parameters<typeof fetch>[] } }) {
  return spy.mock.calls
    .map(([input, init]) =>
      input instanceof Request ? input : new Request(new URL(input, "http://localhost"), init),
    )
    .filter((request) => request.method === "POST");
}

describe("M39 circulation hooks", () => {
  it("keys each online write and refreshes loans, holds and copies", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      const { result } = renderHook(
        () => ({
          loans: useLoans(),
          holds: useHolds(),
          copies: useLibraryCopies(),
          returnLoan: useReturnLoan(),
          renew: useRenewLoan(),
          place: usePlaceHold(),
          cancel: useCancelHold(),
        }),
        { wrapper: wrapper({ db: freshDb() }) },
      );
      await waitFor(() => expect(result.current.copies.isSuccess).toBe(true));

      const mia = mockDb.learners.find((row) => row.id === LEARNER.rvMia)!.roleProfileId;
      await act(async () => {
        await result.current.cancel.mutateAsync({ holdId: LIBRARY_HOLD.rvWaiting });
        await result.current.renew.mutateAsync({ loanId: LIBRARY_LOAN.rvActive });
      });
      mockDb.libraryCopies.find((row) => row.id === LIBRARY_COPY.rvAvailable)!.status = "in_repair";
      await act(async () => {
        await result.current.place.mutateAsync({
          input: { recordId: CATALOGUE_RECORD.rvPonds, borrowerProfileId: mia },
        });
        await result.current.returnLoan.mutateAsync({ loanId: LIBRARY_LOAN.rvActive });
      });

      const keys = postsOf(fetchSpy).map((request) => request.headers.get("Idempotency-Key"));
      expect(keys).toHaveLength(4);
      expect(new Set(keys).size).toBe(4);
      expect(keys.every(Boolean)).toBe(true);
      await waitFor(() => {
        const loan = result.current.loans.data?.items.find(
          (row) => row.id === LIBRARY_LOAN.rvActive,
        );
        expect(loan?.status).toBe("returned");
        expect(result.current.holds.data?.items.some((row) => row.borrowerProfileId === mia)).toBe(
          true,
        );
        const copy = result.current.copies.data?.items.find(
          (row) => row.id === LIBRARY_COPY.rvLoaned,
        );
        expect(copy?.status).toBe("on_hold");
      });
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("issues through the outbox: queued offline, sent once on online, lists refresh", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const reachable = vi.spyOn(window.navigator, "onLine", "get");
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      const { result } = renderHook(
        () => ({ loans: useLoans(), copies: useLibraryCopies(), issue: useIssueLoan() }),
        { wrapper: wrapper({ db: freshDb() }) },
      );
      await waitFor(() => expect(result.current.copies.isSuccess).toBe(true));
      const mia = mockDb.learners.find((row) => row.id === LEARNER.rvMia)!.roleProfileId;
      const today = new Date().toISOString().slice(0, 10);
      const dueOn = new Date(Date.parse(`${today}T00:00:00Z`) + 14 * 86_400_000)
        .toISOString()
        .slice(0, 10);
      const input = {
        clientId: globalThis.crypto.randomUUID(),
        deviceId: null,
        copyId: LIBRARY_COPY.rvAvailable,
        borrowerProfileId: mia,
        dueOn,
      };

      reachable.mockReturnValue(false);
      await act(async () => {
        expect(await result.current.issue.mutateAsync(input)).toMatchObject({ queued: true });
      });
      expect(postsOf(fetchSpy)).toHaveLength(0);

      reachable.mockReturnValue(true);
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
      await waitFor(() => {
        const rows = result.current.loans.data?.items ?? [];
        expect(rows.filter((row) => row.clientId === input.clientId)).toHaveLength(1);
        const copy = result.current.copies.data?.items.find((row) => row.id === input.copyId);
        expect(copy?.status).toBe("on_loan");
      });
      const posts = postsOf(fetchSpy);
      expect(posts).toHaveLength(1);
      expect(posts[0]?.headers.get("Idempotency-Key")).toBeTruthy();
    } finally {
      fetchSpy.mockRestore();
      reachable.mockRestore();
    }
  });
});
