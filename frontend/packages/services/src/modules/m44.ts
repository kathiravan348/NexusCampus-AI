import {
  PAGE_SIZE_MAX,
  QuestionResultSchema,
  SurveySchema,
  ThemeSummarySchema,
  SurveyResponseSchema,
  SurveysAnsweredSchema,
  pageSchema,
  type SurveyResponse,
  type SurveyResponseInput,
} from "@nexus/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "../keys";
import { idempotencyHeaders, useOutboxMutation } from "../mutation";
import { useScopedQuery } from "../query";
import { useSession } from "../session";

const all = { pageSize: PAGE_SIZE_MAX };
const surveyPage = pageSchema(SurveySchema);
const resultPage = pageSchema(QuestionResultSchema);
const themePage = pageSchema(ThemeSummarySchema);

export function useSurveys() {
  return useScopedQuery(
    (s) => queryKeys.m44.surveys(s),
    (c, signal) => c.get("/surveys", surveyPage, all, { signal }),
  );
}

export function useSurvey(surveyId: string) {
  return useScopedQuery(
    (s) => queryKeys.m44.survey(s, surveyId),
    (c, signal) =>
      c.get(`/surveys/${encodeURIComponent(surveyId)}`, SurveySchema, undefined, { signal }),
  );
}

export function useSurveyResults(surveyId: string) {
  return useScopedQuery(
    (s) => queryKeys.m44.results(s, surveyId),
    (c, signal) =>
      c.get(`/surveys/${encodeURIComponent(surveyId)}/results`, resultPage, all, { signal }),
  );
}

export function useSurveyThemes(surveyId: string) {
  return useScopedQuery(
    (s) => queryKeys.m44.themes(s, surveyId),
    (c, signal) =>
      c.get(`/surveys/${encodeURIComponent(surveyId)}/themes`, themePage, all, { signal }),
  );
}

/** The surveys the signed-in person has answered (NEX-311): their own markers only. */
export function useAnsweredSurveys() {
  return useScopedQuery(
    (s) => queryKeys.m44.answered(s),
    (c, signal) => c.get("/surveys/answered", SurveysAnsweredSchema, undefined, { signal }),
  );
}

export interface AnswerSurveyVars {
  readonly surveyId: string;
  readonly input: SurveyResponseInput;
}

/**
 * Answers a survey through the L2 outbox (NEX-311, D111); the same `clientId` never answers twice. The server decides
 * anonymity: an anonymous answer keeps no person, no device and only the day.
 */
export function useAnswerSurvey() {
  const { session } = useSession();
  const qc = useQueryClient();

  return useOutboxMutation<AnswerSurveyVars, SurveyResponse>({
    moduleId: "M44",
    operation: "survey.answer",
    mergeRule: "append-only",
    send: async (client, { surveyId, input }, idempotencyKey) => {
      const response = await client.send(
        "POST",
        `/surveys/${encodeURIComponent(surveyId)}/responses`,
        input,
        SurveyResponseSchema,
        { headers: idempotencyHeaders(idempotencyKey) },
      );
      // Lists, details and the answered ids share the `surveys` prefix.
      if (session) {
        await qc.invalidateQueries({ queryKey: queryKeys.m44.surveys(session).slice(0, -1) });
      }
      return response;
    },
  });
}
