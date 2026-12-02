import type { DiaryEntryInput } from "@nexus/contracts";
import { LEARNER, TENANT, USER, resetMockDb } from "@nexus/mocks";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  useDaySummaries,
  useDiaryEntries,
  useMilestoneProgress,
  useObservations,
  usePickupChecks,
  useRatioSnapshots,
  useRecordDiaryEntry,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => resetMockDb());

describe("M37 hooks", () => {
  it("loads diary, observations, milestones, summaries, pick-ups and ratios", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.littleSteps, userId: USER.lsPriya });
    const { result } = renderHook(
      () => {
        const diary = useDiaryEntries();
        const observations = useObservations();
        const milestones = useMilestoneProgress();
        const summaries = useDaySummaries();
        const pickups = usePickupChecks();
        const ratios = useRatioSnapshots();
        const firstDiary = diary.data?.items[0];
        const obsLearnerId = observations.data?.items[0]?.learnerIds[0] ?? null;
        const milestoneLearnerId = milestones.data?.items[0]?.learnerId ?? null;
        const summaryLearnerId = summaries.data?.items[0]?.learnerId ?? null;
        const firstPickup = pickups.data?.items[0];
        return {
          diary,
          diaryFiltered: useDiaryEntries(firstDiary?.learnerId ?? null, firstDiary?.date ?? null),
          observations,
          observationsByLearner: useObservations(obsLearnerId),
          milestones,
          milestonesByLearner: useMilestoneProgress(milestoneLearnerId),
          summaries,
          summariesByLearner: useDaySummaries(summaryLearnerId),
          pickups,
          pickupsFiltered: usePickupChecks(
            firstPickup?.learnerId ?? null,
            firstPickup?.date ?? null,
          ),
          ratios,
        };
      },
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(() => {
      const {
        diary,
        diaryFiltered,
        observations,
        observationsByLearner,
        milestones,
        milestonesByLearner,
        summaries,
        summariesByLearner,
        pickups,
        pickupsFiltered,
        ratios,
      } = result.current;
      expect(diary.data?.total).toBe(7);
      expect(diaryFiltered.data?.items).toHaveLength(4);
      expect(observations.data?.total).toBe(1);
      expect(observationsByLearner.data?.items).toHaveLength(1);
      expect(milestones.data?.total).toBe(3);
      expect(milestonesByLearner.data?.items).toHaveLength(3);
      expect(summaries.data?.total).toBe(2);
      expect(summariesByLearner.data?.items).toHaveLength(1);
      expect(pickups.data?.total).toBe(5);
      expect(pickupsFiltered.data?.items).toHaveLength(3);
      expect(ratios.data?.total).toBe(2);
    });
  });
});

function setupDiaryRecording() {
  signInAs({ ...ADMIN, tenantId: TENANT.littleSteps, userId: USER.lsPriya });
  const input: DiaryEntryInput = {
    clientId: globalThis.crypto.randomUUID(),
    deviceId: null,
    learnerId: LEARNER.lsIshaan,
    kind: "activity",
    occurredAt: new Date().toISOString(),
    amount: null,
    napEndedAt: null,
    nappyState: null,
    note: null,
    sharedWithFamily: false,
  };
  const hook = renderHook(
    () => ({
      diary: useDiaryEntries(),
      // The entry's `date` is Little Steps' date (Asia/Kolkata), not the UTC date of `occurredAt` (D103).
      filtered: useDiaryEntries(input.learnerId, INSTITUTION_DATE),
      record: useRecordDiaryEntry(),
    }),
    { wrapper: wrapper({ db: freshDb() }) },
  );
  return { ...hook, input };
}

// 01:30 on 3 December in Asia/Kolkata, still 2 December in UTC: the clock is frozen so the test passes at any hour.
const FROZEN_AT = new Date("2026-12-02T20:00:00Z");
const INSTITUTION_DATE = "2026-12-03";

describe("useRecordDiaryEntry", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(FROZEN_AT);
  });
  afterEach(() => vi.useRealTimers());

  it("sends online and refreshes both diary lists", async () => {
    const { result, input } = setupDiaryRecording();
    await waitFor(() => expect(result.current.filtered.isSuccess).toBe(true));

    await act(async () => {
      expect(await result.current.record.mutateAsync(input)).toMatchObject({
        queued: false,
        data: { clientId: input.clientId },
      });
    });

    await waitFor(() => {
      const entry = expect.objectContaining({ clientId: input.clientId });
      expect(result.current.diary.data?.items).toContainEqual(entry);
      expect(result.current.filtered.data?.items).toContainEqual(entry);
    });
  });

  it("queues offline without sending and sends once on online", async () => {
    const reachable = vi.spyOn(window.navigator, "onLine", "get");
    const requests = vi.spyOn(globalThis, "fetch");
    const posts = () =>
      requests.mock.calls.filter(
        ([request, options]) =>
          (options?.method ?? (request instanceof Request ? request.method : null)) === "POST",
      );
    try {
      const { result, input } = setupDiaryRecording();
      await waitFor(() => expect(result.current.filtered.isSuccess).toBe(true));

      reachable.mockReturnValue(false);
      await act(async () => {
        expect(await result.current.record.mutateAsync(input)).toMatchObject({ queued: true });
      });
      expect(posts()).toHaveLength(0);

      reachable.mockReturnValue(true);
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
      await waitFor(() => {
        const rows = result.current.filtered.data?.items ?? [];
        expect(rows.filter((row) => row.clientId === input.clientId)).toHaveLength(1);
      });
      expect(posts()).toHaveLength(1);
    } finally {
      requests.mockRestore();
      reachable.mockRestore();
    }
  });
});
