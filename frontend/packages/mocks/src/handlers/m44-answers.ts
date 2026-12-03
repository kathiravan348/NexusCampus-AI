import {
  SurveyResponseInputSchema,
  SurveyResponseSchema,
  SurveysAnsweredSchema,
  type Survey,
  type SurveyAnswer,
  type SurveyQuestion,
  type SurveyResponse,
} from "@nexus/contracts";
import { HttpResponse, http } from "msw";
import {
  ApiFailure,
  apiError,
  entitled,
  failureResponse,
  ofTenant,
  readViewer,
  tenantDate,
  type Viewer,
} from "../context";
import { mockDb } from "../db";
import { applyScenario, readScenario } from "../scenarios";
import { API_BASE, found, get, ok } from "./route";

/**
 * M44 answering (NEX-311, D111): a learner, guardian or staff member answers an open survey for their audience through
 * the L2 outbox. An anonymous answer keeps no person, no device and only the institution's day (G-6, V-7); a separate
 * "has answered" marker stops repeats and is never stored on, or joined to, the response.
 */

const READ = "m44.survey.read";
const INVALID_FIELD = "Invalid survey field";
const kindFor = { learners: "learner", guardians: "guardian", staff: "staff" } as const;

type Profile = (typeof mockDb.roleProfiles)[number];
const writeKeys = new WeakMap<SurveyResponse, Set<string>>();
/** Markers per response table, so a mock-database reset clears them too. */
const markers = new WeakMap<object, Set<string>>();

function markersOf(): Set<string> {
  const current = markers.get(mockDb.surveyResponses) ?? new Set<string>();
  markers.set(mockDb.surveyResponses, current);
  return current;
}

const markerOf = (tenantId: string, surveyId: string, profileId: string) =>
  JSON.stringify([tenantId, surveyId, profileId]);

function isActive(row: Profile, personId: string, today: string): boolean {
  return (
    row.personId === personId &&
    row.status === "active" &&
    row.effectiveFrom <= today &&
    (row.effectiveTo === null || row.effectiveTo >= today)
  );
}

function hasAnswered(tenantId: string, surveyId: string, profileId: string): boolean {
  return (
    markersOf().has(markerOf(tenantId, surveyId, profileId)) ||
    ofTenant(mockDb.surveyResponses, tenantId).some(
      (row) => row.surveyId === surveyId && row.respondentProfileId === profileId,
    )
  );
}

function fits(question: SurveyQuestion, answer: SurveyAnswer): boolean {
  switch (question.type) {
    case "rating":
      return answer.rating !== null && answer.rating <= question.scaleMax;
    case "single_choice":
    case "multiple_choice": {
      const indexes = answer.optionIndexes;
      const count = question.type === "single_choice" ? indexes.length === 1 : indexes.length >= 1;
      return count && indexes.every((index) => index < question.options.length);
    }
    case "text":
      return answer.text !== null && answer.text.length <= question.maxLength;
  }
}

function answersFit(survey: Survey, answers: readonly SurveyAnswer[]): boolean {
  const byId = new Map(survey.questions.map((question) => [question.id, question]));
  const answered = new Set(answers.map((answer) => answer.questionId));
  return (
    answers.every((answer) => {
      const question = byId.get(answer.questionId);
      return question !== undefined && fits(question, answer);
    }) && survey.questions.every((question) => !question.required || answered.has(question.id))
  );
}

function answer(request: Request, viewer: Viewer, surveyId: unknown, raw: unknown): Response {
  const { tenantId } = viewer;
  const now = new Date();
  const today = tenantDate(tenantId, now);
  const survey = found(ofTenant(mockDb.surveys, tenantId).find((row) => row.id === surveyId));
  const profile = ofTenant(mockDb.roleProfiles, tenantId).find(
    (row) => row.kind === kindFor[survey.audience] && isActive(row, viewer.personId, today),
  );
  if (!profile) throw new ApiFailure("forbidden");
  if (survey.status === "draft" || survey.status === "archived") throw new ApiFailure("not_found");

  const value = request.headers.get("Idempotency-Key")?.trim();
  if (!value) {
    throw new ApiFailure("invalid_request", [
      { path: "Idempotency-Key", message: "Idempotency-Key is required" },
    ]);
  }
  const key = JSON.stringify([tenantId, viewer.userId, new URL(request.url).pathname, value]);
  const clientId =
    typeof raw === "object" && raw !== null && "clientId" in raw ? raw.clientId : undefined;
  const saved = ofTenant(mockDb.surveyResponses, tenantId).find(
    (row) =>
      row.surveyId === survey.id &&
      (writeKeys.get(row)?.has(key) === true ||
        (clientId !== undefined && row.clientId === clientId)),
  );
  if (saved) return HttpResponse.json(saved);

  const parsed = SurveyResponseInputSchema.safeParse(raw);
  if (!parsed.success) {
    const details = parsed.error.issues.map((issue) => ({
      path: issue.path.join(".") || "body",
      message: INVALID_FIELD,
    }));
    return apiError(422, "invalid_request", details);
  }
  const input = parsed.data;
  const inWindow =
    survey.status === "open" &&
    Date.parse(survey.opensAt) <= now.getTime() &&
    now.getTime() < Date.parse(survey.closesAt);
  if (!inWindow || hasAnswered(tenantId, survey.id, profile.id)) throw new ApiFailure("conflict");
  if (!answersFit(survey, input.answers)) throw new ApiFailure("conflict");

  const anonymous = survey.anonymity === "anonymous";
  const response = SurveyResponseSchema.parse({
    id: `srp-${globalThis.crypto.randomUUID()}`,
    tenantId,
    surveyId: survey.id,
    respondentProfileId: anonymous ? null : profile.id,
    anonymous,
    answers: input.answers,
    submittedAt: anonymous ? `${today}T00:00:00Z` : now.toISOString(),
    clientId: input.clientId,
    deviceId: anonymous ? null : input.deviceId,
  });
  writeKeys.set(response, new Set([key]));
  mockDb.surveyResponses.push(response);
  markersOf().add(markerOf(tenantId, survey.id, profile.id));
  return HttpResponse.json(response, { status: 201 });
}

async function answerSurvey(request: Request, surveyId: unknown): Promise<Response> {
  const early = await applyScenario(readScenario(request));
  if (early) return early;
  try {
    const viewer = readViewer(request);
    if (!entitled(viewer.tenantId, "M44")) throw new ApiFailure("module_disabled");
    if (!viewer.permissions.has(READ)) throw new ApiFailure("forbidden");
    const raw: unknown = await request.json().catch(() => undefined);
    return answer(request, viewer, surveyId, raw);
  } catch (error) {
    if (error instanceof ApiFailure) return failureResponse(error);
    throw error;
  }
}

export const m44AnswerHandlers = [
  // Registered before the M44 reads so `/surveys/answered` is not read as a survey id.
  get("/surveys/answered", { module: "M44", permission: READ }, ({ viewer }) => {
    const own = new Set(
      ofTenant(mockDb.roleProfiles, viewer.tenantId)
        .filter((row) => row.personId === viewer.personId)
        .map((row) => row.id),
    );
    const surveyIds = ofTenant(mockDb.surveys, viewer.tenantId)
      .filter((survey) => [...own].some((id) => hasAnswered(viewer.tenantId, survey.id, id)))
      .map((survey) => survey.id);
    return ok(SurveysAnsweredSchema, { surveyIds });
  }),
  http.post(`*${API_BASE}/surveys/:id/responses`, ({ request, params }) =>
    answerSurvey(request, params["id"]),
  ),
];
