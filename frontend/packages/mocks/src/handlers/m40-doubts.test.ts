import { DoubtAnswerSchema, WeakTopicPlanSchema, type DoubtAnswer } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MOCK_HEADER, tenantDate } from "../context";
import { mockDb, resetMockDb } from "../db";
import { DOUBT, DOUBT_ANSWER, PERSON, TENANT, USER, WEAK_TOPIC_PLAN } from "../fixtures";
import { server } from "../node";

const ax = TENANT.apex;

interface SendOptions {
  user?: string;
  tenant?: string;
  key?: string | null;
}

function send(path: string, body: unknown = undefined, options: SendOptions = {}) {
  const { user = USER.axMeena, tenant = ax, key = globalThis.crypto.randomUUID() } = options;
  const headers: Record<string, string> = {
    [MOCK_HEADER.tenant]: tenant,
    [MOCK_HEADER.user]: user,
    "Content-Type": "application/json",
  };
  if (key !== null) headers["Idempotency-Key"] = key;
  return fetch(`http://localhost/api/v1${path}`, {
    method: "POST",
    headers,
    body: body === undefined ? null : JSON.stringify(body),
  });
}

function read(path: string) {
  return fetch(`http://localhost/api/v1${path}`, {
    headers: { [MOCK_HEADER.tenant]: ax, [MOCK_HEADER.user]: USER.axMeena },
  });
}

const meenaStaff = () =>
  mockDb.roleProfiles.find(
    (row) => row.tenantId === ax && row.kind === "staff" && row.personId === PERSON.axMeena,
  )!;
const doubt = (id: string) => mockDb.doubts.find((row) => row.id === id)!;

function unverifiedAiAnswer(): DoubtAnswer {
  const base = mockDb.doubtAnswers.find((row) => row.id === DOUBT_ANSWER.axAi)!;
  const row = { ...base, id: "dba-ax-ai-new", verifiedByStaffProfileId: null };
  mockDb.doubtAnswers.push(row);
  return row;
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  vi.useRealTimers();
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M40 doubt and plan writes — staff", () => {
  it("answers an open doubt and replays the key without a second row", async () => {
    const key = globalThis.crypto.randomUUID();
    const path = `/doubts/${DOUBT.axOpen}/answers`;
    const created = await send(path, { text: "Use the work-energy theorem." }, { key });
    expect(created.status).toBe(201);
    const answer = DoubtAnswerSchema.parse(await created.json());
    expect(answer).toMatchObject({
      kind: "staff",
      aiGenerated: false,
      tier: null,
      sources: [],
      answeredByStaffProfileId: meenaStaff().id,
      verifiedByStaffProfileId: null,
    });
    expect(doubt(DOUBT.axOpen).status).toBe("answered");
    const listed = (await (await read(path)).json()) as { items: { id: string }[] };
    expect(listed.items.map((row) => row.id)).toContain(answer.id);

    const count = mockDb.doubtAnswers.length;
    const replay = await send(path, { text: "Something else" }, { key });
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(answer);
    expect(mockDb.doubtAnswers).toHaveLength(count);
  });

  it("verifies an AI answer, closes a doubt and shares a draft plan", async () => {
    const ai = unverifiedAiAnswer();
    const verified = await send(`/doubts/${DOUBT.axAiAnswered}/answers/${ai.id}/verify`);
    expect(verified.status).toBe(200);
    expect(await verified.json()).toMatchObject({ verifiedByStaffProfileId: meenaStaff().id });

    const key = globalThis.crypto.randomUUID();
    const closed = await send(`/doubts/${DOUBT.axAnswered}/close`, undefined, { key });
    expect(closed.status).toBe(200);
    expect(doubt(DOUBT.axAnswered).status).toBe("closed");
    expect((await send(`/doubts/${DOUBT.axAnswered}/close`, undefined, { key })).status).toBe(200);

    const before = mockDb.weakTopicPlans.find((row) => row.id === WEAK_TOPIC_PLAN.axDraft)!;
    const shared = await send(`/weak-topic-plans/${WEAK_TOPIC_PLAN.axDraft}/share`);
    expect(shared.status).toBe(200);
    const plan = WeakTopicPlanSchema.parse(await shared.json());
    expect(plan).toMatchObject({ status: "shared", sharedByStaffProfileId: meenaStaff().id });
    expect(plan.topics).toEqual(before.topics);
    expect(plan.aiGenerated).toBe(true);
  });

  it("returns 409 for a closed doubt, a staff or checked answer and a shared plan", async () => {
    expect((await send(`/doubts/${DOUBT.axClosed}/answers`, { text: "Late" })).status).toBe(409);
    expect((await send(`/doubts/${DOUBT.axClosed}/close`)).status).toBe(409);
    const staffAnswer = `/doubts/${DOUBT.axAnswered}/answers/${DOUBT_ANSWER.axStaff}/verify`;
    expect((await send(staffAnswer)).status).toBe(409);
    const checked = `/doubts/${DOUBT.axAiAnswered}/answers/${DOUBT_ANSWER.axAi}/verify`;
    expect((await send(checked)).status).toBe(409);
    expect((await send(`/weak-topic-plans/${WEAK_TOPIC_PLAN.axShared}/share`)).status).toBe(409);
    // An answer of another doubt is not found.
    const wrongDoubt = `/doubts/${DOUBT.axOpen}/answers/${DOUBT_ANSWER.axAi}/verify`;
    expect((await send(wrongDoubt)).status).toBe(404);
  });

  it("rejects invalid bodies without echoing the input", async () => {
    const secret = "learner-private-text";
    const path = `/doubts/${DOUBT.axOpen}/answers`;
    for (const body of [{ text: "  " }, { text: "Fine", kind: "ai", note: secret }, undefined]) {
      const res = await send(path, body);
      expect(res.status).toBe(422);
      const text = await res.text();
      expect(text).toContain("Invalid test prep field");
      expect(text).not.toContain(secret);
    }
    expect(doubt(DOUBT.axOpen).status).toBe("open");
  });
});

describe("M40 doubt and plan writes — deny", () => {
  const routes = [
    [`/doubts/${DOUBT.axOpen}/answers`, { text: "Hello" }],
    [`/doubts/${DOUBT.axAiAnswered}/answers/${DOUBT_ANSWER.axAi}/verify`, undefined],
    [`/doubts/${DOUBT.axOpen}/close`, undefined],
    [`/weak-topic-plans/${WEAK_TOPIC_PLAN.axDraft}/share`, undefined],
  ] as const;

  it("denies learners and guardians, and a tenant without M40 first", async () => {
    for (const [path, body] of routes) {
      for (const user of [USER.axArun, USER.axLakshmi]) {
        const res = await send(path, body, { user });
        expect(res.status).toBe(403);
        expect(await res.json()).toMatchObject({ error: { code: "forbidden" } });
      }
      const off = await send(path, body, { user: USER.nbJordan, tenant: TENANT.northbridge });
      expect(off.status).toBe(403);
      expect(await off.json()).toMatchObject({ error: { code: "module_disabled" } });
    }
    expect(doubt(DOUBT.axOpen).status).toBe("open");
  });

  it("denies a staff profile that ended yesterday in the institution's zone (D103)", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-09-20T20:00:00Z"));
    expect(tenantDate(ax)).toBe("2026-09-21");
    const profile = meenaStaff();
    mockDb.roleProfiles[mockDb.roleProfiles.indexOf(profile)] = {
      ...profile,
      effectiveFrom: "2026-01-01",
      effectiveTo: "2026-09-20",
    };
    for (const [path, body] of routes) {
      expect((await send(path, body)).status).toBe(403);
    }
  });

  it("hides other tenants' rows and needs an Idempotency-Key", async () => {
    mockDb.doubts.push({ ...doubt(DOUBT.axOpen), id: "dbt-rv-other", tenantId: TENANT.riverside });
    expect((await send("/doubts/dbt-rv-other/answers", { text: "Hi" })).status).toBe(404);
    expect((await send("/doubts/dbt-rv-other/close")).status).toBe(404);
    const missing = await send(`/doubts/${DOUBT.axOpen}/close`, undefined, { key: null });
    expect(missing.status).toBe(400);
    expect(doubt(DOUBT.axOpen).status).toBe("open");
  });
});
