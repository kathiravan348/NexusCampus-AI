import {
  EMERGENCY_AI_DRAFT,
  EMERGENCY_EVENT,
  LEARNER,
  mockDb,
  TENANT,
  USER,
  resetMockDb,
} from "@nexus/mocks";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  useCrisisLog,
  useEmergencyAiDraft,
  useEmergencyAiDrafts,
  useEmergencyBroadcasts,
  useEmergencyEvent,
  useEmergencyEvents,
  useEndEmergency,
  useMusterEntries,
  useRecordMusterEntry,
  useRecordReunification,
  useReunifications,
  useStartEmergency,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  resetMockDb();
});

describe("M85 hooks", () => {
  it("loads events, broadcasts, muster, reunifications, crisis log and AI drafts", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const storm = EMERGENCY_EVENT.rvStorm;
    const { result } = renderHook(
      () => ({
        events: useEmergencyEvents(),
        real: useEmergencyEvents({ mode: "real" }),
        event: useEmergencyEvent(storm),
        broadcasts: useEmergencyBroadcasts(storm),
        muster: useMusterEntries({ eventId: storm }),
        latest: useMusterEntries({ eventId: storm, latest: true }),
        releases: useReunifications({ learnerId: LEARNER.rvOliver }),
        log: useCrisisLog(storm),
        drafts: useEmergencyAiDrafts({ eventId: storm }),
        draft: useEmergencyAiDraft(EMERGENCY_AI_DRAFT.rvStormAccepted),
        idle: useEmergencyEvent(null),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(
      () => {
        const r = result.current;
        expect(r.events.data?.total).toBe(2);
        expect(r.real.data?.items.map((e) => e.id)).toEqual([storm]);
        expect(r.event.data?.kind).toBe("weather");
        expect(r.broadcasts.data?.items[0]?.aiDraftId).toBe(EMERGENCY_AI_DRAFT.rvStormAccepted);
        expect(r.muster.data?.total).toBe(4);
        expect(r.latest.data?.total).toBe(3);
        expect(r.releases.data?.items[0]?.collectorKind).toBe("guardian");
        expect(r.log.data?.total).toBe(4);
        expect(r.drafts.data?.total).toBe(2);
        expect(r.draft.data?.decision).toBe("accepted");
      },
      { timeout: 5000 },
    );
    expect(result.current.idle.fetchStatus).toBe("idle");
  });

  it("queues muster and reunification offline and sends each once when online", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2027-01-15T10:00:00Z"));
    const connection = vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(true);
    const fetchRequests = vi.spyOn(globalThis, "fetch");
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const db = freshDb();
    const { result, rerender } = renderHook(
      (eventId: string | undefined) => ({
        start: useStartEmergency(),
        end: useEndEmergency(),
        mark: useRecordMusterEntry(),
        release: useRecordReunification(),
        originalMuster: useMusterEntries({
          eventId: EMERGENCY_EVENT.rvStorm,
          personKind: "learner",
        }),
        originalReleases: useReunifications({ learnerId: LEARNER.rvOliver }),
        muster: useMusterEntries({ eventId }),
        releases: useReunifications({ eventId }),
      }),
      { initialProps: undefined as string | undefined, wrapper: wrapper({ db }) },
    );
    await waitFor(
      () => {
        expect(result.current.originalMuster.data?.items[0]?.personRefId).toBeDefined();
        expect(result.current.originalReleases.data?.items[0]?.collectorRefId).toBeTruthy();
      },
      { timeout: 5000 },
    );
    const personRefId = result.current.originalMuster.data!.items[0]!.personRefId;
    const collectorRefId = result.current.originalReleases.data!.items[0]!.collectorRefId;
    connection.mockReturnValue(false);
    const started = await result.current.start.mutateAsync({
      campusId: null,
      kind: "fire",
      mode: "drill",
      title: "Offline test drill",
      clientId: globalThis.crypto.randomUUID(),
      deviceId: null,
    });
    expect(started.queued).toBe(true);
    expect(mockDb.emergencyEvents.some((row) => row.title === "Offline test drill")).toBe(false);
    connection.mockReturnValue(true);
    window.dispatchEvent(new Event("online"));
    await waitFor(() =>
      expect(mockDb.emergencyEvents.some((row) => row.title === "Offline test drill")).toBe(true),
    );
    const event = mockDb.emergencyEvents.find((row) => row.title === "Offline test drill")!;
    rerender(event.id);
    await waitFor(
      () => {
        expect(result.current.muster.data?.total).toBe(0);
        expect(result.current.releases.data?.total).toBe(0);
      },
      { timeout: 5000 },
    );

    function posts(path: string) {
      return fetchRequests.mock.calls.filter(([input, init]) => {
        const url = input instanceof Request ? input.url : String(input);
        const method = input instanceof Request ? input.method : init?.method;
        return method === "POST" && new URL(url, window.location.origin).pathname.endsWith(path);
      });
    }

    connection.mockReturnValue(false);
    const shared = { eventId: event.id, deviceId: "test-tablet" };
    await act(async () => {
      const marked = await result.current.mark.mutateAsync({
        ...shared,
        clientId: globalThis.crypto.randomUUID(),
        personKind: "learner",
        personRefId,
        status: "safe",
        assemblyPoint: null,
        at: event.startedAt,
      });
      const released = await result.current.release.mutateAsync({
        ...shared,
        clientId: globalThis.crypto.randomUUID(),
        learnerId: LEARNER.rvOliver,
        collectorKind: "guardian",
        collectorRefId,
        verification: "photo_id",
        releasedAt: event.startedAt,
      });
      expect(marked.queued).toBe(true);
      expect(released.queued).toBe(true);
    });
    expect(posts("/muster-entries")).toHaveLength(0);
    expect(posts("/reunifications")).toHaveLength(0);

    connection.mockReturnValue(true);
    window.dispatchEvent(new Event("online"));
    await waitFor(
      () => {
        expect(result.current.muster.data?.total).toBe(1);
        expect(result.current.releases.data?.total).toBe(1);
      },
      { timeout: 5000 },
    );
    expect(posts("/muster-entries")).toHaveLength(1);
    expect(posts("/reunifications")).toHaveLength(1);
    const finish = { clientId: globalThis.crypto.randomUUID(), deviceId: null };
    await act(async () => {
      const ended = await result.current.end.mutateAsync({ eventId: event.id, ...finish });
      expect(ended.queued).toBe(false);
    });
    const endPosts = posts(`/emergency-events/${event.id}/end`);
    expect(endPosts).toHaveLength(1);
    const [request, init] = endPosts[0]!;
    const body =
      request instanceof Request ? await request.clone().json() : JSON.parse(String(init?.body));
    expect(body).toEqual(finish);
  });
});
