import {
  ROLE_ASSIGNMENTS,
  SURVEY,
  SURVEY_QUESTION,
  TENANT,
  THEME_SUMMARY,
  USER,
  mockDb,
  resetMockDb,
  roleId,
} from "@nexus/mocks";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  useAnswerSurvey,
  useAnsweredSurveys,
  useSurvey,
  useSurveyResults,
  useSurveyThemes,
  useSurveys,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => resetMockDb());

describe("M44 hooks", () => {
  it("loads and parses survey lists, details, aggregate results and themes", async () => {
    const tenantId = TENANT.northbridge;
    const admin = ROLE_ASSIGNMENTS.find(
      (row) => row.roleId === roleId(tenantId, "admin") || row.roleId === roleId(tenantId, "owner"),
    )!;
    signInAs({ ...ADMIN, tenantId, userId: admin.userId });
    const surveyId = SURVEY.nbCourseFeedback;
    const { result } = renderHook(
      () => ({
        surveys: useSurveys(),
        survey: useSurvey(surveyId),
        results: useSurveyResults(surveyId),
        themes: useSurveyThemes(surveyId),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(() => {
      const { surveys, survey, results, themes } = result.current;
      expect(surveys.data?.total).toBe(2);
      expect(survey.data?.id).toBe(surveyId);
      expect(results.data?.items).toHaveLength(2);
      expect(themes.data?.items.map((row) => row.id)).toEqual([THEME_SUMMARY.nbCoursePublished]);
    });
  });
});

describe("M44 answering hooks (NEX-311)", () => {
  it("queues an answer offline, sends it once with its key and refreshes the answered list", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-20T15:00:00Z"));
    const base = mockDb.surveys.find((row) => row.id === SURVEY.nbCourseFeedback)!;
    const surveyId = "srv-nb-course-open";
    mockDb.surveys.push({
      ...base,
      id: surveyId,
      status: "open",
      opensAt: "2026-11-01T13:00:00Z",
      closesAt: "2026-11-30T23:00:00Z",
    });
    signInAs({ ...ADMIN, tenantId: TENANT.northbridge, userId: USER.nbJordan });
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const reachable = vi.spyOn(window.navigator, "onLine", "get");
    const posts = () =>
      fetchSpy.mock.calls
        .map(([input, init]) =>
          input instanceof Request ? input : new Request(new URL(input, "http://localhost"), init),
        )
        .filter(
          (request) =>
            request.method === "POST" && new URL(request.url).pathname.endsWith("/responses"),
        );
    try {
      const { result } = renderHook(
        () => ({ answered: useAnsweredSurveys(), answer: useAnswerSurvey() }),
        { wrapper: wrapper({ db: freshDb() }) },
      );
      await waitFor(() => expect(result.current.answered.data?.surveyIds).toEqual([]));

      const blank = { rating: null, optionIndexes: [], text: null };
      const input = {
        clientId: globalThis.crypto.randomUUID(),
        deviceId: null,
        answers: [
          { ...blank, questionId: SURVEY_QUESTION.nbCourseRating, rating: 5 },
          { ...blank, questionId: SURVEY_QUESTION.nbCourseFormat, optionIndexes: [0] },
          { ...blank, questionId: SURVEY_QUESTION.nbCourseNotes, text: "Clear labs." },
        ],
      };
      fetchSpy.mockClear();
      reachable.mockReturnValue(false);
      await act(async () => {
        expect(await result.current.answer.mutateAsync({ surveyId, input })).toMatchObject({
          queued: true,
        });
      });
      expect(posts()).toHaveLength(0);
      reachable.mockReturnValue(true);
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
      await waitFor(() => expect(result.current.answered.data?.surveyIds).toEqual([surveyId]));
      expect(posts()).toHaveLength(1);
      expect(posts()[0]?.headers.get("Idempotency-Key")).toBeTruthy();
      const rows = mockDb.surveyResponses.filter((row) => row.clientId === input.clientId);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ anonymous: true, respondentProfileId: null });
    } finally {
      fetchSpy.mockRestore();
      reachable.mockRestore();
      vi.useRealTimers();
    }
  });
});
