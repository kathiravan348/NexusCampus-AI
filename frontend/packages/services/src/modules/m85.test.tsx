import {
  EMERGENCY_AI_DRAFT,
  EMERGENCY_EVENT,
  LEARNER,
  TENANT,
  USER,
  resetMockDb,
} from "@nexus/mocks";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  useCrisisLog,
  useEmergencyAiDraft,
  useEmergencyAiDrafts,
  useEmergencyBroadcasts,
  useEmergencyEvent,
  useEmergencyEvents,
  useMusterEntries,
  useReunifications,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => resetMockDb());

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
});
