import {
  CLASS_SESSION,
  LEARNER,
  PACK_PURCHASE,
  SESSION_BOOKING,
  SESSION_PACK,
  TENANT,
  USER,
  resetMockDb,
} from "@nexus/mocks";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  useBookSession,
  useCancelBooking,
  useRecordPackPurchase,
  useCatalogueCourses,
  useClassSessions,
  useLevelExams,
  usePackPurchases,
  usePracticeFeedback,
  useSessionBookings,
  useSessionPacks,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => resetMockDb());

describe("M41 hooks", () => {
  it("loads courses, packs, sessions, bookings, exams and practice feedback", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.harmony, userId: USER.hmWeiLing });
    const { result } = renderHook(
      () => ({
        courses: useCatalogueCourses(),
        packs: useSessionPacks(),
        purchases: usePackPurchases(),
        purchasesByLearner: usePackPurchases(LEARNER.hmChloe),
        sessions: useClassSessions(),
        sessionsInRange: useClassSessions("2026-11-22", "2026-11-27"),
        bookings: useSessionBookings(),
        bookingsBySession: useSessionBookings(CLASS_SESSION.hmTrial),
        exams: useLevelExams(),
        examsByLearner: useLevelExams(LEARNER.hmRachel),
        feedback: usePracticeFeedback(),
        feedbackByLearner: usePracticeFeedback(LEARNER.hmMarcus),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(() => {
      const {
        courses,
        packs,
        purchases,
        purchasesByLearner,
        sessions,
        sessionsInRange,
        bookings,
        bookingsBySession,
        exams,
        examsByLearner,
        feedback,
        feedbackByLearner,
      } = result.current;
      expect(courses.data?.total).toBe(3);
      expect(packs.data?.total).toBe(2);
      expect(purchases.data?.total).toBe(4);
      expect(purchasesByLearner.data?.items).toHaveLength(1);
      expect(sessions.data?.total).toBe(6);
      expect(sessionsInRange.data?.items).toHaveLength(3);
      expect(bookings.data?.total).toBe(6);
      expect(bookingsBySession.data?.items).toHaveLength(1);
      expect(exams.data?.total).toBe(5);
      expect(examsByLearner.data?.items).toHaveLength(3);
      expect(feedback.data?.total).toBe(2);
      expect(feedbackByLearner.data?.items).toHaveLength(1);
    });
  });
});

// 14:00 on 3 December in Asia/Singapore, before the scheduled studio session on 7 December.
const FROZEN_AT = new Date("2026-12-03T06:00:00Z");

function setupWrites() {
  signInAs({ ...ADMIN, tenantId: TENANT.harmony, userId: USER.hmWeiLing });
  return renderHook(
    () => ({
      purchases: usePackPurchases(),
      sessions: useClassSessions(),
      bookings: useSessionBookings(),
      record: useRecordPackPurchase(),
      book: useBookSession(),
      cancel: useCancelBooking(),
    }),
    { wrapper: wrapper({ db: freshDb() }) },
  );
}

describe("M41 staff write hooks (NEX-309)", () => {
  it("keys online writes, books through the outbox and refreshes the lists", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(FROZEN_AT);
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const reachable = vi.spyOn(window.navigator, "onLine", "get");
    const requests = () =>
      fetchSpy.mock.calls.map(([input, init]) =>
        input instanceof Request ? input : new Request(new URL(input, "http://localhost"), init),
      );
    const posts = (path: string) =>
      requests().filter(
        (request) => request.method === "POST" && new URL(request.url).pathname.endsWith(path),
      );
    try {
      const { result } = setupWrites();
      await waitFor(() => {
        expect(result.current.purchases.isSuccess).toBe(true);
        expect(result.current.sessions.isSuccess).toBe(true);
        expect(result.current.bookings.isSuccess).toBe(true);
      });

      fetchSpy.mockClear();
      const trial = {
        packId: SESSION_PACK.hmTrial,
        learnerId: LEARNER.hmRachel,
        feeInvoiceId: null,
      };
      await act(async () => {
        await result.current.record.mutateAsync(trial);
      });
      expect(posts("/pack-purchases")[0]?.headers.get("Idempotency-Key")).toBeTruthy();
      await waitFor(() => expect(result.current.purchases.data?.total).toBe(5));

      fetchSpy.mockClear();
      const reads = () =>
        requests()
          .filter((request) => request.method === "GET")
          .map((request) => new URL(request.url).pathname);
      await act(async () => {
        await result.current.cancel.mutateAsync({
          bookingId: SESSION_BOOKING.hmBooked,
          input: { by: "institution" },
        });
      });
      expect(
        posts(`/session-bookings/${SESSION_BOOKING.hmBooked}/cancel`)[0]?.headers.get(
          "Idempotency-Key",
        ),
      ).toBeTruthy();
      expect(reads()).toEqual(
        expect.arrayContaining([
          expect.stringMatching(/\/pack-purchases$/),
          expect.stringMatching(/\/class-sessions$/),
          expect.stringMatching(/\/session-bookings$/),
        ]),
      );

      fetchSpy.mockClear();
      const input = {
        clientId: globalThis.crypto.randomUUID(),
        deviceId: null,
        sessionId: CLASS_SESSION.hmScheduled,
        learnerId: LEARNER.hmChloe,
        purchaseId: PACK_PURCHASE.hmActive,
        makeUpForBookingId: null,
      };
      reachable.mockReturnValue(false);
      await act(async () => {
        expect(await result.current.book.mutateAsync(input)).toMatchObject({ queued: true });
      });
      expect(posts("/session-bookings")).toHaveLength(0);
      reachable.mockReturnValue(true);
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
      await waitFor(() => {
        const rows = result.current.bookings.data?.items ?? [];
        expect(rows.filter((row) => row.clientId === input.clientId)).toHaveLength(1);
      });
      expect(posts("/session-bookings")).toHaveLength(1);
      expect(posts("/session-bookings")[0]?.headers.get("Idempotency-Key")).toBeTruthy();
    } finally {
      fetchSpy.mockRestore();
      reachable.mockRestore();
      vi.useRealTimers();
    }
  });
});
