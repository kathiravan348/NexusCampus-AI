import { PAGE_SIZE_MAX } from "@nexus/contracts";
import { TENANT, USER, resetMockDb } from "@nexus/mocks";
import { useIsRestoring } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  useLiveJoins,
  useLiveRecordings,
  useLiveSession,
  useLiveSessions,
  useLiveSummary,
  usePublishLiveSummary,
  useScheduleLiveSession,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => {
  vi.restoreAllMocks();
  resetMockDb();
});

describe("M36 hooks", () => {
  it("loads live sessions, joins, recordings and summary", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const { result } = renderHook(
      () => {
        const sessions = useLiveSessions();
        const mathSession = sessions.data?.items.find(
          (row) => row.title.includes("Fractions") && row.status === "ended",
        );
        const sessionId = mathSession?.id ?? null;
        const courseSpaceId = mathSession?.courseSpaceId ?? null;
        return {
          sessions,
          sessionsBySpace: useLiveSessions(courseSpaceId),
          session: useLiveSession(sessionId),
          joins: useLiveJoins(sessionId),
          recordings: useLiveRecordings(sessionId),
          summary: useLiveSummary(sessionId),
        };
      },
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(() => {
      const { sessions, sessionsBySpace, session, joins, recordings, summary } = result.current;
      expect(sessions.data?.total).toBe(4);
      expect(sessionsBySpace.data?.total).toBe(2);
      expect(session.data?.status).toBe("ended");
      expect(joins.data?.total).toBe(2);
      expect(recordings.data?.total).toBe(1);
      expect(recordings.data?.items[0]?.status).toBe("ready");
      expect(summary.data?.aiGenerated).toBe(true);
      expect(summary.data?.status).toBe("published");
    });
  });
});

const liveInput = {
  courseSpaceId: "space-fractions",
  title: "Fractions revision",
  scheduledStart: "2026-11-30T12:00:00Z",
  scheduledEnd: "2026-11-30T13:00:00Z",
  hostStaffProfileIds: ["staff-teacher"],
  recordingEnabled: false,
  attendanceFromJoins: true,
};
const scheduled = {
  ...liveInput,
  id: "session-new",
  tenantId: TENANT.riverside,
  provider: "demo",
  status: "scheduled",
  timetableSlotId: null,
  externalMeetingId: null,
  actualStart: null,
  actualEnd: null,
  createdAt: "2026-11-29T12:00:00Z",
  updatedAt: "2026-11-29T12:00:00Z",
};
const draft = {
  id: "summary-fractions",
  tenantId: TENANT.riverside,
  sessionId: "session-fractions",
  recordingId: "recording-fractions",
  aiGenerated: true,
  language: "en-IN",
  tier: "balanced",
  summary: "Fractions describe parts of a whole.",
  chapters: [],
  status: "draft",
  publishedByStaffProfileId: null,
  publishedAt: null,
  createdAt: "2026-11-28T12:00:00Z",
};
const published = {
  ...draft,
  status: "published",
  publishedByStaffProfileId: "staff-teacher",
  publishedAt: "2026-11-29T12:00:00Z",
};

describe("M36 online writes", () => {
  it("refreshes both session lists and the published summary", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const keys: (string | null)[] = [];
    let sessions: (typeof scheduled)[] = [];
    let summary: typeof draft | typeof published = draft;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const resource =
        input instanceof Request ? input : new URL(String(input), "http://localhost");
      const request = new Request(resource, init);
      const url = new URL(request.url);
      if (request.method === "POST") {
        keys.push(request.headers.get("Idempotency-Key"));
        if (url.pathname.endsWith("/live-sessions")) {
          expect(await request.json()).toEqual(liveInput);
          sessions = [scheduled];
          return Response.json(scheduled, { status: 201 });
        }
        expect(url.pathname).toMatch(/\/session-fractions\/summary\/publish$/);
        expect(await request.text()).toBe("");
        summary = published;
        return Response.json(published);
      }
      if (url.pathname.endsWith("/summary")) return Response.json(summary);
      expect(url.pathname).toMatch(/\/live-sessions$/);
      const space = url.searchParams.get("courseSpaceId");
      const items = sessions.filter((row) => space === null || row.courseSpaceId === space);
      return Response.json({ items, total: items.length, page: 1, pageSize: PAGE_SIZE_MAX });
    });

    const { result } = renderHook(
      () => ({
        all: useLiveSessions(),
        bySpace: useLiveSessions(liveInput.courseSpaceId),
        summary: useLiveSummary(draft.sessionId),
        schedule: useScheduleLiveSession(),
        publish: usePublishLiveSummary(),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );
    await waitFor(() => {
      expect(result.current.all.data?.total).toBe(0);
      expect(result.current.bySpace.data?.total).toBe(0);
      expect(result.current.summary.data?.status).toBe("draft");
    });
    await act(async () => {
      await result.current.schedule.mutateAsync({ input: liveInput });
      await result.current.publish.mutateAsync({ sessionId: draft.sessionId });
    });
    await waitFor(() => {
      expect(result.current.all.data?.items).toEqual([scheduled]);
      expect(result.current.bySpace.data?.items).toEqual([scheduled]);
      expect(result.current.summary.data).toEqual(published);
    });
    expect(keys).toEqual([expect.any(String), expect.any(String)]);
    expect(new Set(keys).size).toBe(2);
  });

  it("rejects both writes offline without making a request", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const { result } = renderHook(
      () => ({
        restoring: useIsRestoring(),
        schedule: useScheduleLiveSession(),
        publish: usePublishLiveSummary(),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );
    await waitFor(() => expect(result.current.restoring).toBe(false));
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const fetch = vi.spyOn(globalThis, "fetch");
    await act(async () => {
      await expect(result.current.schedule.mutateAsync({ input: liveInput })).rejects.toThrow(
        "Connect to save",
      );
      await expect(
        result.current.publish.mutateAsync({ sessionId: draft.sessionId }),
      ).rejects.toThrow("Connect to save");
    });
    expect(fetch).not.toHaveBeenCalled();
  });
});
