import { SurveyResponseSchema, SurveysAnsweredSchema, type Survey } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { PERSON, SURVEY, SURVEY_QUESTION as Q, TENANT, USER } from "../fixtures";
import { server } from "../node";

const nb = TENANT.northbridge;
const rv = TENANT.riverside;
const OPEN = "srv-nb-course-open";

interface SendOptions {
  user?: string;
  tenant?: string;
  key?: string | null;
}

function send(surveyId: string, body: unknown, options: SendOptions = {}) {
  const { user = USER.nbJordan, tenant = nb, key = globalThis.crypto.randomUUID() } = options;
  const headers: Record<string, string> = {
    [MOCK_HEADER.tenant]: tenant,
    [MOCK_HEADER.user]: user,
    "Content-Type": "application/json",
  };
  if (key !== null) headers["Idempotency-Key"] = key;
  return fetch(`http://localhost/api/v1/surveys/${surveyId}/responses`, {
    method: "POST",
    headers,
    body: body === undefined ? null : JSON.stringify(body),
  });
}

async function answered(user: string, tenant: string) {
  const res = await fetch("http://localhost/api/v1/surveys/answered", {
    headers: { [MOCK_HEADER.tenant]: tenant, [MOCK_HEADER.user]: user },
  });
  expect(res.status).toBe(200);
  return SurveysAnsweredSchema.parse(await res.json()).surveyIds;
}

const ans = (questionId: string, patch: object) => ({
  questionId,
  rating: null,
  optionIndexes: [],
  text: null,
  ...patch,
});
const courseAnswers = [
  ans(Q.nbCourseRating, { rating: 4 }),
  ans(Q.nbCourseFormat, { optionIndexes: [1] }),
  ans(Q.nbCourseNotes, { text: "More pair-programming time." }),
];
const input = (answers: readonly object[] = courseAnswers) => ({
  clientId: globalThis.crypto.randomUUID(),
  deviceId: "dev-nb-jordan-phone",
  answers,
});
const staffAnswers = [
  ans(Q.rvStaffWorkload, { rating: 3 }),
  ans(Q.rvStaffSupport, { text: "Shared marking days." }),
];
const responsesOf = (surveyId: string) =>
  mockDb.surveyResponses.filter((row) => row.surveyId === surveyId);

/** An open copy of the closed anonymous course survey, inside its window at the frozen time. */
function openCourseSurvey(patch: Partial<Survey> = {}) {
  const base = mockDb.surveys.find((row) => row.id === SURVEY.nbCourseFeedback)!;
  mockDb.surveys.push({
    ...base,
    id: OPEN,
    status: "open",
    opensAt: "2026-11-01T13:00:00Z",
    closesAt: "2026-11-30T23:00:00Z",
    ...patch,
  });
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  vi.useRealTimers();
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M44 answering — anonymity and replay", () => {
  it("stores an anonymous answer with no person, no device and only the institution's day", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    // 03:00 UTC on 21 Nov is still 20 Nov in Northbridge (New York).
    vi.setSystemTime(new Date("2026-11-21T03:00:00Z"));
    openCourseSurvey();
    const body = input();
    const res = await send(OPEN, body);
    expect(res.status).toBe(201);
    const text = await res.text();
    expect(text).not.toContain(PERSON.nbJordan);
    expect(text).not.toContain("dev-nb-jordan-phone");
    const saved = SurveyResponseSchema.parse(JSON.parse(text));
    expect(saved).toMatchObject({
      anonymous: true,
      respondentProfileId: null,
      deviceId: null,
      submittedAt: "2026-11-20T00:00:00Z",
      clientId: body.clientId,
    });
    expect(await answered(USER.nbJordan, nb)).toContain(OPEN);
    expect(await answered(USER.nbRobert, nb)).not.toContain(OPEN);

    // The outbox replays the same client id: one row, the stored answer.
    const replay = await send(OPEN, body);
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(saved);
    expect(responsesOf(OPEN)).toHaveLength(1);
    // A second, new answer is refused by the marker, not by the (anonymous) row.
    expect((await send(OPEN, input())).status).toBe(409);
  });

  it("stores a confidential staff answer with its person and time", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-09-15T10:00:00Z"));
    const helen = mockDb.roleProfiles.find(
      (row) => row.tenantId === rv && row.kind === "staff" && row.personId === PERSON.rvHelen,
    )!;
    const body = { ...input(staffAnswers), deviceId: null };
    const options = { user: USER.rvHelen, tenant: rv };
    const res = await send(SURVEY.rvStaffWellbeing, body, options);
    expect(res.status).toBe(201);
    expect(SurveyResponseSchema.parse(await res.json())).toMatchObject({
      anonymous: false,
      respondentProfileId: helen.id,
      submittedAt: "2026-09-15T10:00:00.000Z",
    });
    expect(await answered(USER.rvHelen, rv)).toEqual([SURVEY.rvStaffWellbeing]);
    // Tom answered in the fixtures already.
    const tom = { user: USER.rvTom, tenant: rv };
    expect((await send(SURVEY.rvStaffWellbeing, input(staffAnswers), tom)).status).toBe(409);
    expect(await answered(USER.rvTom, rv)).toEqual([SURVEY.rvStaffWellbeing]);
  });
});

describe("M44 answering — refusals", () => {
  it("refuses answers that do not fit the survey's questions", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-20T15:00:00Z"));
    openCourseSurvey();
    const [rating, format, notes] = courseAnswers as [object, object, object];
    const cases = [
      [rating, format], // required text missing
      [ans(Q.nbCourseRating, { rating: 6 }), format, notes], // above the 5-point scale
      [rating, ans(Q.nbCourseFormat, { optionIndexes: [0, 1] }), notes], // single choice twice
      [rating, ans(Q.nbCourseFormat, { optionIndexes: [9] }), notes], // no such option
      [rating, ans(Q.nbCourseFormat, { text: "Labs" }), notes], // wrong kind
      [...courseAnswers, ans(Q.nbFacClarity, { rating: 3 })], // another survey's question
      [rating, format, ans(Q.nbCourseNotes, { text: "x".repeat(501) })], // above maxLength
    ];
    for (const answers of cases) {
      expect((await send(OPEN, input(answers))).status).toBe(409);
    }
    expect(responsesOf(OPEN)).toHaveLength(0);
  });

  it("rejects invalid bodies without echoing answer text", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-20T15:00:00Z"));
    openCourseSurvey();
    const secret = "my-private-feedback";
    for (const body of [
      { ...input(), respondentProfileId: secret },
      { ...input(), anonymous: false },
      { ...input([ans(Q.nbCourseNotes, { text: secret, rating: 2 })]) },
      { clientId: "not-a-uuid", deviceId: null, answers: [] },
      undefined,
    ]) {
      const res = await send(OPEN, body);
      expect(res.status).toBe(422);
      const text = await res.text();
      expect(text).toContain("Invalid survey field");
      expect(text).not.toContain(secret);
    }
  });

  it("refuses closed, out-of-window, draft and archived surveys", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-20T15:00:00Z"));
    expect((await send(SURVEY.nbCourseFeedback, input())).status).toBe(409);
    openCourseSurvey({ closesAt: "2026-11-10T23:00:00Z" });
    expect((await send(OPEN, input())).status).toBe(409);
    const learnerOptions = { user: USER.rvHelen, tenant: rv };
    // Helen has no learner or guardian profile: the audience check comes first.
    expect((await send(SURVEY.rvGeneralLibrary, input(), learnerOptions)).status).toBe(403);
    const staffDraft = mockDb.surveys.find((row) => row.id === SURVEY.rvStaffWellbeing)!;
    mockDb.surveys.push({ ...staffDraft, id: "srv-rv-staff-draft", status: "draft" });
    mockDb.surveys.push({ ...staffDraft, id: "srv-rv-staff-archived", status: "archived" });
    for (const id of ["srv-rv-staff-draft", "srv-rv-staff-archived"]) {
      expect((await send(id, input(staffAnswers), learnerOptions)).status).toBe(404);
    }
  });

  it("denies other audiences, a tenant without M44 first, other tenants and a missing key", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-20T15:00:00Z"));
    openCourseSurvey();
    for (const user of [USER.nbPatricia, USER.nbElena]) {
      const res = await send(OPEN, input(), { user });
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "forbidden" } });
    }
    expect((await send(SURVEY.rvStaffWellbeing, input(staffAnswers))).status).toBe(404);
    expect((await send(OPEN, input(), { key: null })).status).toBe(400);

    mockDb.entitlements = mockDb.entitlements.filter(
      (row) => row.tenantId !== nb || row.moduleId !== "M44",
    );
    const off = await send(OPEN, input());
    expect(off.status).toBe(403);
    expect(await off.json()).toMatchObject({ error: { code: "module_disabled" } });
    expect(responsesOf(OPEN)).toHaveLength(0);
  });
});
