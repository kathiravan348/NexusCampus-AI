import type { TutorSettingsInput } from "@nexus/contracts";
import { TENANT, USER, resetMockDb } from "@nexus/mocks";
import { useIsRestoring } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  useLearningPaths,
  useMasteryRecords,
  useSaveTutorSettings,
  useTutorMessages,
  useTutorSessions,
  useTutorSettings,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => {
  vi.restoreAllMocks();
  resetMockDb();
});

const saveInput = {
  enabled: false,
  mode: "socratic",
  audience: "teens",
  sourceContentIds: [],
  dailyMessageLimit: 25,
  transcriptsVisibleToStaff: false,
} satisfies TutorSettingsInput;

describe("M35 hooks", () => {
  it("loads mastery, learning paths, tutor settings, sessions and messages", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const { result } = renderHook(
      () => {
        const mastery = useMasteryRecords();
        const paths = useLearningPaths();
        const sessions = useTutorSessions();
        const path = paths.data?.items[0];
        const learnerId = path?.learnerId ?? null;
        const courseSpaceId = path?.courseSpaceId ?? null;
        const sessionId = sessions.data?.items[0]?.id ?? null;
        return {
          mastery,
          masteryByLearner: useMasteryRecords(learnerId),
          masteryBySpace: useMasteryRecords(null, courseSpaceId),
          paths,
          pathsByLearner: useLearningPaths(learnerId),
          tutorSettings: useTutorSettings(courseSpaceId),
          sessions,
          sessionsBySpace: useTutorSessions(courseSpaceId),
          messages: useTutorMessages(sessionId),
        };
      },
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(() => {
      const {
        mastery,
        masteryByLearner,
        masteryBySpace,
        paths,
        pathsByLearner,
        tutorSettings,
        sessions,
        sessionsBySpace,
        messages,
      } = result.current;
      expect(mastery.data?.total).toBe(2);
      expect(masteryByLearner.data?.items).toHaveLength(1);
      expect(masteryByLearner.data?.items[0]?.level).toBe("mastered");
      expect(masteryBySpace.data?.items).toHaveLength(1);
      expect(masteryBySpace.data?.items).toEqual(masteryByLearner.data?.items);
      expect(paths.data?.total).toBe(1);
      expect(pathsByLearner.data?.items).toEqual(paths.data?.items);
      expect(tutorSettings.data?.mode).toBe("hints_only");
      expect(sessions.data?.total).toBe(1);
      expect(sessionsBySpace.data?.items).toEqual(sessions.data?.items);
      expect(messages.data?.total).toBe(2);
    });
  });

  it("refreshes the tutor settings query after saving", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const { result } = renderHook(
      () => {
        const courseSpaceId = useLearningPaths().data?.items[0]?.courseSpaceId ?? null;
        return {
          settings: useTutorSettings(courseSpaceId),
          save: useSaveTutorSettings(),
        };
      },
      { wrapper: wrapper({ db: freshDb() }) },
    );
    await waitFor(() => expect(result.current.settings.data?.mode).toBe("hints_only"));
    const courseSpaceId = result.current.settings.data!.courseSpaceId;

    await act(async () => {
      await result.current.save.mutateAsync({ courseSpaceId, input: saveInput });
    });

    await waitFor(() => expect(result.current.settings.data).toMatchObject(saveInput));
  });

  it("rejects an offline save before sending a request", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const { result } = renderHook(
      () => ({ restoring: useIsRestoring(), save: useSaveTutorSettings() }),
      { wrapper: wrapper({ db: freshDb() }) },
    );
    await waitFor(() => expect(result.current.restoring).toBe(false));

    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const fetch = vi.spyOn(globalThis, "fetch");
    await act(async () => {
      await expect(
        result.current.save.mutateAsync({ courseSpaceId: "space-offline", input: saveInput }),
      ).rejects.toThrow("Connect to save");
    });
    expect(fetch).not.toHaveBeenCalled();
  });
});
